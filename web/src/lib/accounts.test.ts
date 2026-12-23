import { describe, expect, it } from 'vitest';
import type { Account, AccountPriority, Limit, SavedReset } from '@/api';
import { at, NOW_MS } from '@/test-utils/time';
import {
  accountTitle,
  groupByProvider,
  isLapsing,
  primaryLimit,
  priorityBehind,
  priorityReason,
  resetKind,
  resetOutlook,
  resetWindow,
  limitSeverity,
  KNOWN_PROVIDERS,
  providerName,
  severityOf,
  limitTag,
  shortLimitLabel,
} from './accounts';
import { formatShort } from './format';

const base: Account = {
  id: '00000000000000a1',
  provider: 'anthropic',
  paused: false,
  pausable: false,
  blocks: [],
  limits: [],
};

describe('providerName', () => {
  it('names the providers it knows and passes the rest through', () => {
    expect(providerName('openai-codex')).toBe('OpenAI Codex');
    expect(providerName('some-new-provider')).toBe('some-new-provider');
  });

  it('knows every provider omp can hold a credential for', () => {
    expect(KNOWN_PROVIDERS).toHaveLength(104);
    expect(KNOWN_PROVIDERS).toEqual([...KNOWN_PROVIDERS].sort());
    expect(providerName('google-gemini-cli')).toBe('Gemini CLI');
    expect(providerName('zai-coding-plan')).toBe('Z.ai Coding Plan');
  });
});

describe('accountTitle', () => {
  it('prefers the email, then the kind of credential', () => {
    expect(accountTitle({ ...base, email: 'one@example.com' })).toBe('one@example.com');
    expect(accountTitle({ ...base, kind: 'api_key' })).toBe('Anthropic API key');
    expect(accountTitle(base)).toBe('Anthropic account');
  });
});

describe('groupByProvider', () => {
  it('groups accounts and keeps the order they arrived in', () => {
    const groups = groupByProvider([
      { ...base, id: 'a' },
      { ...base, id: 'b', provider: 'openrouter' },
      { ...base, id: 'c' },
    ]);

    expect(groups.map(group => [group.provider, group.accounts.map(account => account.id)])).toEqual([
      ['anthropic', ['a', 'c']],
      ['openrouter', ['b']],
    ]);
  });
});

describe('shortLimitLabel', () => {
  it('drops the product in front and the word limit behind', () => {
    expect(shortLimitLabel({ id: 'a', label: 'Claude 7 Day (Fable)' })).toBe('7 Day Fable');
    expect(shortLimitLabel({ id: 'b', label: 'Weekly limit' })).toBe('Weekly');
    expect(shortLimitLabel({ id: 'c', label: '7 days' })).toBe('7 days');
    expect(shortLimitLabel({ id: 'd', label: 'Claude' })).toBe('Claude');
  });
});

describe('limitTag', () => {
  it('names a window by how long it lasts and the model it is kept for', () => {
    expect(limitTag({ id: 'a', label: 'Claude 5 Hour', windowSeconds: 5 * 3600 })).toBe('5h');
    expect(limitTag({ id: 'b', label: 'Claude 7 Day (Fable)', windowSeconds: 7 * 86_400 })).toBe('7d Fable');
    expect(limitTag({ id: 'c', label: 'Claude 5 Hour', windowLabel: '5 Hour' })).toBe('5h');
    expect(limitTag({ id: 'd', label: 'Weekly limit', windowLabel: 'Weekly' })).toBe('7d');
    expect(limitTag({ id: 'e', label: 'Monthly limit', windowLabel: 'Monthly' })).toBe('1mo');
    expect(limitTag({ id: 'f', label: 'Burst', windowSeconds: 900 })).toBe('15m');
    // Nothing to read: the short label.
    expect(limitTag({ id: 'g', label: 'Claude credits limit' })).toBe('credits');
  });
});

describe('primaryLimit', () => {
  const later = '2026-10-01T00:00:00Z';
  const sooner = '2026-09-27T00:00:00Z';

  it('takes the window whose reset is furthest away, the first on a tie', () => {
    const limits = [
      { id: '5h', label: '5 Hour', usedFraction: 0.9, resetsAt: sooner },
      { id: '7d', label: '7 Day', usedFraction: 0.3, resetsAt: later },
      { id: '7d:fable', label: '7 Day (Fable)', usedFraction: 0.2, resetsAt: later },
    ];

    expect(primaryLimit(limits)?.id).toBe('7d');
  });

  it('counts windows that reset within the hour of each other as one, the first listed', () => {
    // Anthropic reports a week's two limits a second apart, the model's own later.
    const limits = [
      { id: '5h', label: '5 Hour', usedFraction: 0.9, resetsAt: sooner },
      { id: '7d', label: '7 Day', usedFraction: 0.81, resetsAt: '2026-09-30T23:59:59Z' },
      { id: '7d:fable', label: '7 Day (Fable)', usedFraction: 0, resetsAt: later },
    ];

    expect(primaryLimit(limits)?.id).toBe('7d');
  });

  it('never takes a window known to be shorter, however close the week is to its reset', () => {
    // The week ends at 02:00 and the five hours at 01:20: within the hour, and still not the same window.
    const fiveHour = {
      id: '5h',
      label: '5 Hour',
      usedFraction: 0.28,
      resetsAt: '2026-11-18T01:20:00Z',
      windowSeconds: 18_000,
    };
    const week = {
      id: '7d',
      label: '7 Day',
      usedFraction: 0.99,
      resetsAt: '2026-11-18T02:00:00Z',
      windowSeconds: 604_800,
    };
    const fable = { ...week, id: '7d:fable', label: '7 Day (Fable)', usedFraction: 0.02 };

    expect(primaryLimit([fiveHour, week, fable])?.id).toBe('7d');
    // Even one that resets after the week.
    expect(primaryLimit([{ ...fiveHour, resetsAt: '2026-11-19T00:00:00Z' }, week])?.id).toBe('7d');
  });

  it('lets a window of unknown length compete on its reset', () => {
    // OpenCode Go gives its five hours and week a length, and its month none.
    const limits = [
      { id: 'rolling-5h', label: '5 Hour limit', usedFraction: 0, resetsAt: sooner, windowSeconds: 18_000 },
      { id: 'weekly', label: 'Weekly limit', usedFraction: 0, resetsAt: sooner, windowSeconds: 604_800 },
      { id: 'monthly', label: 'Monthly limit', usedFraction: 0.27, resetsAt: later },
    ];

    expect(primaryLimit(limits)?.id).toBe('monthly');
  });

  it('skips windows that report no usage, and copes without reset times', () => {
    expect(
      primaryLimit([
        { id: '5h', label: '5 Hour', resetsAt: later },
        { id: 'a', label: 'A', usedFraction: 0.1 },
        { id: 'b', label: 'B', usedFraction: 0.2 },
      ])?.id
    ).toBe('a');
    // Without reset times, still not a shorter window.
    expect(
      primaryLimit([
        { id: '5h', label: '5 Hour', usedFraction: 0.5, windowSeconds: 18_000 },
        { id: '7d', label: '7 Day', usedFraction: 0.1, windowSeconds: 604_800 },
      ])?.id
    ).toBe('7d');
    expect(primaryLimit([{ id: '5h', label: '5 Hour' }])).toBeUndefined();
    expect(primaryLimit([])).toBeUndefined();
  });
});

describe('severityOf', () => {
  it('warns at four fifths used and alarms at all of it', () => {
    expect(severityOf(0)).toBe('normal');
    expect(severityOf(0.79)).toBe('normal');
    expect(severityOf(0.8)).toBe('warn');
    expect(severityOf(0.99)).toBe('warn');
    expect(severityOf(1)).toBe('danger');
    expect(severityOf(1.4)).toBe('danger');
  });
});

describe('limitSeverity', () => {
  it("follows the provider's status, then the used share", () => {
    const limit = { id: '7d', label: '7 Day' };
    expect(limitSeverity(limit)).toBe('normal');
    expect(limitSeverity({ ...limit, usedFraction: 0.79, status: 'ok' })).toBe('normal');
    expect(limitSeverity({ ...limit, usedFraction: 0.8 })).toBe('warn');
    expect(limitSeverity({ ...limit, usedFraction: 0.2, status: 'warning' })).toBe('warn');
    expect(limitSeverity({ ...limit, usedFraction: 1 })).toBe('danger');
    expect(limitSeverity({ ...limit, usedFraction: 0.5, status: 'exhausted' })).toBe('danger');
  });
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** A Claude seat's week, resetting in two days, its session in three hours. */
const seat: Limit[] = [
  { id: '5h', label: '5 Hour', usedFraction: 0.2, resetsAt: at(3 * HOUR), windowSeconds: 5 * 3600 },
  { id: '7d', label: '7 Day', usedFraction: 0.6, resetsAt: at(2 * DAY), windowSeconds: WEEK / 1000 },
];

describe('resetWindow', () => {
  it("is the longest window the reset clears, or the account's own when it does not say", () => {
    expect(resetWindow({ state: 'unknown', scope: 'full', clears: ['5h', '7d'] }, seat)?.id).toBe('7d');
    expect(resetWindow({ state: 'unknown', scope: 'full', clears: ['5h'] }, seat)?.id).toBe('5h');
    expect(resetWindow({ state: 'unknown', scope: 'full', clears: [] }, seat)?.id).toBe('7d');
    expect(resetWindow({ state: 'unknown', scope: 'full', clears: [] }, [])).toBeUndefined();
  });
});

describe('isLapsing', () => {
  const reset = (expiresIn: number, more: Partial<SavedReset> = {}): SavedReset => ({
    state: 'unknown',
    scope: 'full',
    clears: ['7d'],
    expiresAt: at(expiresIn),
    ...more,
  });

  it('is when the reset expires before its window resets on its own', () => {
    expect(isLapsing(reset(DAY), seat, NOW_MS)).toBe(true);
    // Its window resets first, so there is a later one to spend it in.
    expect(isLapsing(reset(3 * DAY), seat, NOW_MS)).toBe(false);
    // A reset for the session alone has a session after this one.
    expect(isLapsing(reset(DAY, { state: 'unknown', scope: 'full', clears: ['5h'] }), seat, NOW_MS)).toBe(false);
    // One that does not say what it clears is read against the account's own window.
    expect(isLapsing(reset(DAY, { state: 'unknown', scope: 'full', clears: [] }), seat, NOW_MS)).toBe(true);
  });

  it('leaves out a reset that cannot be spent, never expires or has expired', () => {
    expect(isLapsing(reset(DAY, { usable: false, state: 'unavailable' }), seat, NOW_MS)).toBe(false);
    // On cooldown it can still be spent before it expires.
    expect(isLapsing(reset(DAY, { usable: true, state: 'cooldown' }), seat, NOW_MS)).toBe(true);
    expect(isLapsing(reset(DAY, { usable: true }), seat, NOW_MS)).toBe(true);
    expect(isLapsing({ state: 'unknown', scope: 'full', clears: ['7d'] }, seat, NOW_MS)).toBe(false);
    expect(isLapsing(reset(-HOUR), seat, NOW_MS)).toBe(false);
  });

  it('calls one lapsing in its last day when its window gives no reset time', () => {
    const untimed: Limit[] = [{ id: '7d', label: '7 Day', usedFraction: 0.6 }];
    expect(isLapsing(reset(2 * DAY), untimed, NOW_MS)).toBe(false);
    expect(isLapsing(reset(DAY), untimed, NOW_MS)).toBe(true);
    expect(isLapsing(reset(DAY), [], NOW_MS)).toBe(true);
  });
});

describe('resetOutlook', () => {
  it('says when the first spendable reset expires and how many are lapsing', () => {
    const account: Account = {
      ...base,
      limits: seat,
      resets: {
        available: 4,
        saved: [
          { state: 'unknown', scope: 'full', clears: ['7d'], expiresAt: at(3 * DAY) },
          { state: 'unavailable', scope: 'full', clears: ['7d'], usable: false, expiresAt: at(HOUR) },
          { state: 'unknown', scope: 'full', clears: ['7d'], expiresAt: at(DAY) },
          { state: 'unknown', scope: 'full', clears: ['7d'], expiresAt: at(2 * HOUR) },
          { state: 'unknown', scope: 'full', clears: ['7d'] },
        ],
      },
    };
    const soonest = account.resets!.saved![3];
    expect(resetOutlook(account, NOW_MS)).toEqual({
      nextAt: NOW_MS + 2 * HOUR,
      next: soonest,
      lapsing: 2,
      lapsingAt: NOW_MS + 2 * HOUR,
      lapsingReset: soonest,
    });
  });

  it('has nothing to say without resets', () => {
    expect(resetOutlook(base, NOW_MS)).toEqual({ lapsing: 0 });
    expect(resetOutlook({ ...base, resets: { available: 2, usable: 0 } }, NOW_MS)).toEqual({ lapsing: 0 });
  });
});

describe('resetKind', () => {
  it("names a full reset, or the model's week a reset is for", () => {
    expect(resetKind({ state: 'ready', scope: 'full', clears: [] })).toBe('full reset');
    expect(resetKind({ state: 'ready', scope: 'model', model: 'Fable', clears: ['anthropic:7d:fable'] })).toBe(
      'Fable week'
    );
  });
});

describe('priorityReason', () => {
  const ranked: AccountPriority = {
    position: 0,
    rank: 1,
    standing: 'ranked',
    reason: 'headroom',
    usageRanked: true,
    blocked: false,
    inReserve: false,
    hot: false,
    accountPriority: 0,
  };

  it("says in a few words why the gateway's ranking puts an account where it stands", () => {
    expect(priorityReason({ ...ranked, weekUsed: 0.25 }, NOW_MS)).toBe('75% left');
    expect(priorityReason({ ...ranked, reason: 'reserve', reservePct: 10 }, NOW_MS)).toBe('under 10%');
    expect(priorityReason({ ...ranked, reason: 'priority', accountPriority: 5 }, NOW_MS)).toBe('priority 5');
    expect(priorityReason({ ...ranked, reason: 'blocked', blockedUntil: at(3 * HOUR) }, NOW_MS)).toBe(
      `blocked ${formatShort(3 * HOUR)}`
    );
    expect(priorityReason({ ...ranked, reason: 'lapsing', lapsingAt: at(-HOUR) }, NOW_MS)).toBe('reset lapsing');
    expect(priorityReason({ ...ranked, reason: 'order', usageRanked: false }, NOW_MS)).toBe('stored order');
  });

  it('says what put an account behind the one before it, and nothing for the first', () => {
    expect(priorityBehind(ranked)).toBeUndefined();
    expect(priorityBehind({ ...ranked, behindBecause: 'reserve' })).toBe(
      'Behind the account before it because of its reserve'
    );
  });
});
