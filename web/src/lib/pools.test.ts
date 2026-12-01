import { describe, expect, it } from 'vitest';
import type { Account, UsageTrend } from '@/api';
import { at, NOW_MS } from '@/test-utils/time';
import { forecastPool, headlinePools, poolLimits, type Pool } from './pools';
import { projectPool, projectWindow, valueAlong } from './timeline';

const HOUR = 3_600_000;

function account(id: string, provider: string, limits: Account['limits']): Account {
  return { id, provider, paused: false, pausable: true, blocks: [], limits };
}

describe('poolLimits', () => {
  it('adds a window up over the accounts of a provider that report it', () => {
    const pools = poolLimits(
      [
        account('a', 'anthropic', [
          { id: '5h', label: 'Claude 5 Hour' },
          { id: '7d', label: 'Claude 7 Day', usedFraction: 0.75, resetsAt: at(20 * HOUR) },
        ]),
        account('b', 'anthropic', [
          { id: '5h', label: 'Claude 5 Hour', usedFraction: 0.5, resetsAt: at(4 * HOUR) },
          { id: '7d', label: 'Claude 7 Day', usedFraction: 0.25, resetsAt: at(32 * HOUR) },
        ]),
        account('c', 'openai-codex', [{ id: '7d', label: '7 days', usedFraction: 0.9 }]),
      ],
      NOW_MS
    );

    expect(pools.map(pool => [pool.provider, pool.limitId, pool.label, pool.seats])).toEqual([
      ['anthropic', '7d', '7 Day', 2],
      ['anthropic', '5h', '5 Hour', 1],
      ['openai-codex', '7d', '7 days', 1],
    ]);

    const [week, fiveHour, codex] = pools;
    // Three quarters of one seat and a quarter of the other: one seat's worth, half of the two.
    expect(week?.used).toBeCloseTo(1);
    expect(week?.usedFraction).toBeCloseTo(0.5);
    expect(week?.severity).toBe('normal');
    expect(week?.nextReset).toBe(at(20 * HOUR));
    expect(week?.staggered).toBe(true);

    // The seat that does not report its five-hour window is not counted in it.
    expect(fiveHour?.usedFraction).toBeCloseTo(0.5);
    expect(fiveHour?.staggered).toBe(false);

    expect(codex?.usedFraction).toBeCloseTo(0.9);
    expect(codex?.severity).toBe('warn');
    expect(codex?.nextReset).toBeUndefined();
  });

  it('counts an account over its limit as one, and ignores resets that have passed', () => {
    const [pool] = poolLimits(
      [
        account('a', 'x', [{ id: 'w', label: 'Week', usedFraction: 1.6, resetsAt: at(-HOUR) }]),
        account('b', 'x', [{ id: 'w', label: 'Week', usedFraction: 1, resetsAt: at(-2 * HOUR) }]),
      ],
      NOW_MS
    );

    expect(pool?.used).toBe(2);
    expect(pool?.usedFraction).toBe(1);
    expect(pool?.severity).toBe('danger');
    expect(pool?.nextReset).toBeUndefined();
  });

  it('has nothing to add up without reported usage', () => {
    expect(poolLimits([account('a', 'openrouter', [])], NOW_MS)).toEqual([]);
    expect(poolLimits([], NOW_MS)).toEqual([]);
  });
});

describe('headlinePools', () => {
  it('keeps one window per provider: the one that resets last', () => {
    const pools = poolLimits(
      [
        account('a', 'anthropic', [
          { id: '5h', label: 'Claude 5 Hour', usedFraction: 0.5, resetsAt: at(4 * HOUR) },
          { id: '7d', label: 'Claude 7 Day', usedFraction: 0.75, resetsAt: at(20 * HOUR) },
          { id: '7d:fable', label: 'Claude 7 Day (Fable)', usedFraction: 0.1, resetsAt: at(20 * HOUR) },
        ]),
        account('c', 'opencode-go', [
          { id: 'weekly', label: 'Weekly limit', usedFraction: 0, resetsAt: at(72 * HOUR) },
          { id: 'monthly', label: 'Monthly limit', usedFraction: 0.27, resetsAt: at(264 * HOUR) },
        ]),
        account('d', 'x', [{ id: 'w', label: 'Week', usedFraction: 0.5 }]),
      ],
      NOW_MS
    );

    expect(headlinePools(pools).map(pool => [pool.provider, pool.limitId])).toEqual([
      ['anthropic', '7d'],
      ['opencode-go', 'monthly'],
      ['x', 'w'],
    ]);
    expect(headlinePools([])).toEqual([]);
  });

  it('never heads a provider with a shorter window, nor with a model window a second later', () => {
    const pools = poolLimits(
      [
        account('a', 'anthropic', [
          // The five hours reset after the week does, and are still not the budget.
          { id: '5h', label: 'Claude 5 Hour', usedFraction: 0.3, resetsAt: at(3 * HOUR), windowSeconds: 18_000 },
          { id: '7d', label: 'Claude 7 Day', usedFraction: 0.99, resetsAt: at(HOUR - 1000), windowSeconds: 604_800 },
          {
            id: '7d:fable',
            label: 'Claude 7 Day (Fable)',
            usedFraction: 0.02,
            resetsAt: at(HOUR),
            windowSeconds: 604_800,
          },
        ]),
      ],
      NOW_MS
    );

    expect(headlinePools(pools).map(pool => pool.limitId)).toEqual(['7d']);
  });
});

describe('forecastPool', () => {
  const week = (used: number, resetsIn: number): Account['limits'][number] => ({
    id: '7d',
    label: 'Claude 7 Day',
    usedFraction: used,
    resetsAt: at(resetsIn),
    windowSeconds: 7 * 24 * 3600,
  });
  /** A seat's record over the last ten hours, climbing to where it stands now at `perHour`. */
  const climb = (id: string, used: number, perHour: number): UsageTrend => ({
    accountId: id,
    limitId: '7d',
    points: [
      { at: at(-10 * HOUR), usedFraction: used - 10 * perHour },
      { at: at(-HOUR), usedFraction: used - perHour },
    ],
  });
  const seat = (id: string, limits: Account['limits'], extra: Partial<Account> = {}): Account => ({
    ...account(id, 'anthropic', limits),
    fetchedAt: at(-10_000),
    ...extra,
  });
  const pool = (accounts: Account[]): Pool => poolLimits(accounts, NOW_MS)[0]!;

  it('adds up each seat at its own pace to the first reset', () => {
    const accounts = [seat('a', [week(0.4, 10 * HOUR)]), seat('b', [week(0.2, 40 * HOUR)])];
    const trends = [climb('a', 0.4, 0.02), climb('b', 0.2, 0.01)];

    const projection = forecastPool(pool(accounts), accounts, trends, NOW_MS)!;
    expect(projection.nextReset).toBe(NOW_MS + 10 * HOUR);
    // In ten hours: a at 60%, b at 30%; together 45%.
    expect(projection.atReset).toBeCloseTo(0.45, 3);
    expect(projection.dryAt).toBeUndefined();
  });

  it('says when every seat is spent before capacity comes back', () => {
    const accounts = [seat('a', [week(0.8, 30 * HOUR)]), seat('b', [week(0.9, 40 * HOUR)])];
    const trends = [climb('a', 0.8, 0.02), climb('b', 0.9, 0.02)];

    const projection = forecastPool(pool(accounts), accounts, trends, NOW_MS)!;
    // a is spent in ten hours, b in five: the pool is dry when the last goes, at ten.
    expect(projection.dryAt).toBeCloseTo(NOW_MS + 10 * HOUR, -3);
    expect(projection.atReset).toBe(1);
  });

  it('agrees with the lane: a paused seat holds level, a blocked one waits for its block to lift', () => {
    const accounts = [
      seat('a', [week(0.5, 20 * HOUR)], { paused: true }),
      seat('b', [week(0.5, 30 * HOUR)], { blockedUntil: at(10 * HOUR) }),
    ];
    const trends = [climb('a', 0.5, 0.05), climb('b', 0.5, 0.01)];

    const projection = forecastPool(pool(accounts), accounts, trends, NOW_MS)!;
    // a holds at 50%; b holds until ten hours, then gains ten points by the reset at twenty.
    expect(projection.atReset).toBeCloseTo(0.55, 3);
    // b's share is what its lane draws at that moment.
    const lane = projectWindow({
      used: 0.5,
      now: NOW_MS,
      end: NOW_MS + 7 * 24 * HOUR,
      perHour: 0.01,
      resetsAt: NOW_MS + 30 * HOUR,
      heldUntil: NOW_MS + 10 * HOUR,
    });
    expect(valueAlong(lane.points, NOW_MS + 20 * HOUR)).toBeCloseTo(0.6, 3);
  });

  it('says nothing when nothing is being used', () => {
    const accounts = [seat('a', [week(0.4, 10 * HOUR)])];
    expect(forecastPool(pool(accounts), accounts, [climb('a', 0.4, 0)], NOW_MS)).toBeUndefined();
  });

  it('says nothing when a seat has no record to read a pace from', () => {
    const accounts = [seat('a', [week(0.4, 10 * HOUR)]), seat('b', [week(0.2, 40 * HOUR)])];
    expect(forecastPool(pool(accounts), accounts, [climb('a', 0.4, 0.02)], NOW_MS)).toBeUndefined();
  });

  it("says nothing when a seat's usage is old", () => {
    const accounts = [seat('a', [week(0.4, 10 * HOUR)], { fetchedAt: at(-40 * 60_000) })];
    expect(forecastPool(pool(accounts), accounts, [climb('a', 0.4, 0.02)], NOW_MS)).toBeUndefined();
  });
});

describe('projectPool', () => {
  it('needs a seat and a reset to come', () => {
    expect(projectPool([], NOW_MS)).toBeUndefined();
    expect(projectPool([{ used: 0.5, perHour: 0.1 }], NOW_MS)).toBeUndefined();
  });

  it('counts a spent seat as spent from now', () => {
    const projection = projectPool(
      [
        { used: 1, perHour: 0, resetsAt: NOW_MS + 20 * HOUR },
        { used: 0.5, perHour: 0.1, resetsAt: NOW_MS + 30 * HOUR },
      ],
      NOW_MS
    )!;
    expect(projection.dryAt).toBeCloseTo(NOW_MS + 5 * HOUR, -3);
  });
});
