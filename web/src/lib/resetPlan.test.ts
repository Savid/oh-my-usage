import { describe, expect, it } from 'vitest';
import type { Account, ResetPlan } from '@/api';
import { resetPlanSeats as seats, seatFixture } from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { resetOutlook } from './accounts';
import { formatDateTime } from './format';
import { planAge, planLine, planMark, plannedResets, planOnTrack, priorityMark, planSteps } from './resetPlan';

const HOUR = 3_600_000;
const line = (account: Account, now = NOW_MS): string | undefined => planLine(account, now)?.text;
const planned = (account: Account, over: Partial<ResetPlan>): Account => ({
  ...account,
  resetPlan: { ...account.resetPlan!, ...over },
});
const titles = (account: Account, now = NOW_MS): string[] =>
  planSteps(account, now).map(step => `${step.state}: ${step.title}`);

describe('planLine', () => {
  it('says each state in one plain line', () => {
    expect(line(seats.nextWindow)).toBe('Priority once its week resets in 69m, to spend its full reset');
    expect(line(seats.filling)).toBe('Priority in 12h, to fill and spend its full reset');
    expect(line(seats.fillingFirst)).toBe('First now, to fill and spend its full reset');
    expect(line(seats.due)).toBe('About to spend its full reset');
    expect(line(seats.held)).toBe('Full reset held: cooling down for 5h');
    expect(line(seats.paused)).toBe('Paused, but still spends its full reset in 1d 8h');
    // With too little used, a pause keeps it from ever being worth spending.
    expect(line(planned(seats.paused, { minUsed: 0.5 }))).toBe('Paused: its full reset is wasted unless it is resumed');
    // First only when the gateway ranks it first, however late it is.
    expect(line(seats.several)).toBe('Priority now, to fill and spend its full reset');
    expect(line(seats.blocked)).toBe('Fills to 98% once unblocked, then spends its full reset');
    expect(line(seats.spent)).toBe('Spent its full reset 12m ago');
  });

  it('says nothing without a plan, or once the reset has expired', () => {
    expect(planLine(seatFixture, NOW_MS)).toBeUndefined();
    expect(planLine(seats.filling, NOW_MS + 5 * 24 * HOUR)).toBeUndefined();
    expect(planLine(seats.spent, NOW_MS + 25 * HOUR)).toBeUndefined();
  });

  it('names the window whose reset it gives, so the row does not say it twice', () => {
    expect(planLine(seats.nextWindow, NOW_MS)?.resetOf).toBe('anthropic:7d');
    expect(planLine(seats.filling, NOW_MS)?.resetOf).toBeUndefined();
  });

  it('says how old the plan is only once the gateway has missed a few', () => {
    expect(planLine(seats.filling, NOW_MS)?.old).toBeUndefined();
    expect(planLine(seats.old, NOW_MS)?.old).toBe(22 * 60_000);
    expect(planAge([seats.filling, seats.old], NOW_MS)).toBe(22 * 60_000);
  });

  it('names a model reset by its model', () => {
    expect(line(planned(seats.due, { scope: 'model', model: 'Fable' }))).toBe('About to spend its Fable reset');
  });

  it('keeps up with the clock between two plans', () => {
    // The week ended by itself since: what was next is under way.
    expect(line(seats.nextWindow, NOW_MS + 70 * 60_000)).toBe('Priority now, to fill and spend its full reset');
    // Its window is full, or its last hours have begun with enough used.
    expect(line(planned(seats.filling, { spendAtUsed: 0.3 }))).toBe('About to spend its full reset');
    expect(line(planned(seats.filling, { spendBy: at(-1) }))).toBe('About to spend its full reset');
    // Its last hours have begun with too little used to be worth a reset.
    expect(line(planned(seats.filling, { spendBy: at(-1), minUsed: 0.5 }))).toBe(
      'Full reset held: needs 50% of the week used'
    );
  });

  it.each([
    ['retrying', 'the last try failed, it will try again'],
    ['attempted', 'already tried once'],
    ['low-usage', 'needs 25% of the week used'],
    ['old-usage', 'its usage is out of date'],
    ['turned-off', 'spending it is turned off in the gateway'],
    ['not-covered', 'a limit it does not clear is spent'],
    ['not-needed', 'it can only be spent on a spent limit'],
    ['not-expiring', 'it is not about to expire'],
    ['reserve', 'kept in reserve'],
    ['unusable', 'the provider will not spend it yet'],
    ['other', 'the gateway is not spending it now'],
  ] as const)('says why a reset is held: %s', (hold, words) => {
    expect(line(planned(seats.held, { hold }))).toBe(`Full reset held: ${words}`);
  });
});

describe('planSteps', () => {
  it('runs from the week resetting by itself to the reset expiring', () => {
    const steps = planSteps(seats.nextWindow, NOW_MS);

    expect(titles(seats.nextWindow)).toEqual([
      'now: Week resets on its own',
      'next: Gets priority',
      'next: Full reset spent',
      'next: Full reset expires',
    ]);
    expect(steps[0]?.at).toBe(NOW_MS + 69 * 60_000);
    // It should have been full before the week even starts: no date to aim for.
    expect(steps[1]).toMatchObject({
      note: 'The gateway prefers it from the moment it resets, until about 98% full.',
      at: undefined,
    });
    expect(steps[2]).toMatchObject({ at: NOW_MS + 32 * HOUR, by: true });
    expect(steps[2]?.note).toBe(
      'When the week is about 98% full; at the latest by this time, if at least 25% is used.'
    );
    expect(steps[3]?.at).toBe(NOW_MS + 38 * HOUR);
  });

  it('puts the dated ends in the order they come', () => {
    expect(titles(seats.fillingFirst)).toEqual([
      'now: Filling the week to 98%',
      'next: Full reset spent',
      'next: Full reset expires',
      'next: Week resets on its own',
    ]);
    // Past the point where it gives back more in the next week, it is kept, not lost.
    expect(titles(seats.filling)).toEqual([
      'now: Filling the week to 98%',
      'next: Gets priority',
      'next: Full reset spent',
      'next: Full reset kept for the next week',
      'next: Week resets on its own',
      'next: Full reset expires',
    ]);
  });

  it('says what keeps an account from filling', () => {
    expect(planSteps(seats.paused, NOW_MS)[0]?.note).toBe(
      'At 40% now. Paused: the gateway sends it nothing until it is resumed.'
    );
    expect(titles(seats.paused)[0]).toBe('now: Waiting to fill the week to 98%');
    expect(titles(seats.blocked)[0]).toBe('now: Waiting to fill the week to 98%');
    expect(planSteps(seats.blocked, NOW_MS)[0]?.note).toBe('At 55% now. Blocked for 2h; it fills after that.');
  });

  it('covers a reset about to be spent, held, and spent', () => {
    expect(titles(seats.due)).toEqual(['now: Full reset about to be spent', 'next: Week resets on its own']);
    expect(titles(seats.held)).toEqual([
      'now: Full reset held',
      'next: Full reset expires',
      'next: Week resets on its own',
    ]);
    expect(planSteps(seats.held, NOW_MS)[0]?.note).toBe('Cooling down for 5h.');
    expect(titles(seats.spent)).toEqual(['done: Full reset spent', 'now: Week resets on its own']);
    expect(planSteps(seatFixture, NOW_MS)).toEqual([]);
  });

  it('keeps the reset just spent ahead of the plan for another', () => {
    expect(titles({ ...seats.due, resetSpent: seats.spent.resetSpent })).toEqual([
      'done: Full reset spent',
      'now: Full reset about to be spent',
      'next: Week resets on its own',
    ]);
  });
});

describe('priorityMark', () => {
  it('says when the gateway starts to prefer an account, while that is ahead', () => {
    expect(priorityMark(seats.filling, NOW_MS)).toEqual({ at: NOW_MS + 12 * HOUR, text: 'priority in 12h' });
    expect(priorityMark(seats.fillingFirst, NOW_MS)).toBeUndefined();
    // First already, the moment changes nothing; at the reset, the reset says it; paused, it never comes.
    expect(priorityMark({ ...seats.filling, priority: seats.fillingFirst.priority }, NOW_MS)).toBeUndefined();
    expect(priorityMark(seats.nextWindow, NOW_MS)).toBeUndefined();
    expect(priorityMark({ ...seats.filling, paused: true }, NOW_MS)).toBeUndefined();
  });

  it('waits for the week to reset, and says when both are known', () => {
    const later = planned(seats.nextWindow, { fillBy: at(50 * HOUR) });
    expect(line(later)).toBe('Priority in 2d 2h, after its week resets, to spend its full reset');
    expect(planLine(later, NOW_MS)?.resetOf).toBeUndefined();
    expect(priorityMark(later, NOW_MS)?.at).toBe(NOW_MS + 50 * HOUR);
  });
});

describe('planOnTrack and planMark', () => {
  it('trusts the gateway only with a current plan it is acting on', () => {
    expect(planOnTrack(seats.filling, NOW_MS)).toBe(true);
    expect(planOnTrack(seats.nextWindow, NOW_MS)).toBe(true);
    // A pause stops traffic, not the spend: with enough used it is on its way.
    expect(planOnTrack(seats.paused, NOW_MS)).toBe(true);
    const low = planned(seats.paused, { minUsed: 0.5 });
    for (const seat of [seats.held, low, seats.old, seats.spent, seatFixture]) {
      expect(planOnTrack(seat, NOW_MS)).toBe(false);
      expect(planMark(seat, NOW_MS)).toBeUndefined();
    }
  });

  it('marks the latest moment it is spent', () => {
    expect(planMark(seats.fillingFirst, NOW_MS)).toEqual({ at: NOW_MS + 32 * HOUR, text: 'full reset within 1d 8h' });
    expect(planMark(seats.due, NOW_MS)).toBeUndefined();
  });

  it('leaves only the planned reset out of what is lapsing', () => {
    expect(resetOutlook(seats.fillingFirst, NOW_MS).lapsing).toBe(1);
    expect(resetOutlook(seats.fillingFirst, NOW_MS, true).lapsing).toBe(0);
    const [saved] = seats.fillingFirst.resets!.saved!;
    const two = { ...seats.fillingFirst, resets: { available: 2, saved: [saved!, { ...saved!, planned: undefined }] } };
    expect(resetOutlook(two, NOW_MS, true).lapsing).toBe(1);
  });
});

describe('plannedResets', () => {
  it('lists the planned ones by when they are spent at the latest, or expire when held', () => {
    const { nextWindow, filling, due, held, spent } = seats;
    const entries = plannedResets([seatFixture, held, filling, nextWindow, due, spent], NOW_MS);

    expect(entries.map(entry => [entry.account.id, entry.when])).toEqual([
      [due.id, 'about now'],
      [nextWindow.id, `by ${formatDateTime(NOW_MS + 32 * HOUR)}`],
      [held.id, `expires ${formatDateTime(NOW_MS + 38 * HOUR)}`],
      [filling.id, `by ${formatDateTime(NOW_MS + 54 * HOUR)}`],
    ]);
  });
});
