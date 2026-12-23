import type { Account, Limit, ResetPlan } from '@/api';
import { primaryLimit } from './accounts';
import { formatDateTime, formatPercent, formatShort } from './format';

// Every word about what the gateway plans for a saved reset is worked out
// here, from the plan and the clock. A plan is a forecast: when a reset is
// spent depends on demand, so nothing here promises a moment, only a latest.

/** A plan older than this is called out: the gateway plans every 5 minutes. */
const OLD_PLAN_MS = 15 * 60_000;

/** How long a reset the gateway spent stays worth a word. */
const SPENT_MS = 24 * 3_600_000;

const DAY_S = 86_400;

function time(iso: string | undefined): number | undefined {
  return iso === undefined ? undefined : Date.parse(iso);
}

/** What a reset is called: "full reset", or "Fable reset" for one that clears a model's limit. */
function kindOf(reset: { scope: ResetPlan['scope']; model?: string }): string {
  return reset.scope === 'model' ? `${reset.model ?? 'model'} reset` : 'full reset';
}

function sentence(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a limit's window is called: "week", "Fable week", "5h window". */
function windowName(limit: Limit | undefined): string {
  const model = /\(([^)]+)\)/.exec(limit?.label ?? '')?.[1];
  const seconds = limit?.windowSeconds;
  if (seconds === 7 * DAY_S) return model ? `${model} week` : 'week';
  if (seconds === undefined) return 'window';
  return seconds < DAY_S ? `${Math.round(seconds / 3600)}h window` : `${Math.round(seconds / DAY_S)}d window`;
}

/** An account's plan as it stands now: a moment it names may have passed since the gateway planned. */
interface Reading {
  state: ResetPlan['state'];
  hold?: ResetPlan['hold'];
  kind: string;
  window: string;
  limitId?: string;
  used?: number;
  /** How full the window is when the reset is spent. */
  full?: string;
  minUsed?: number;
  resetsAt?: number;
  fillBy?: number;
  spendBy?: number;
  lostBy?: number;
  expiresAt?: number;
  /** How old the plan is, when it is too old to stand on. */
  old?: number;
}

function read(account: Account, now: number): Reading | undefined {
  const plan = account.resetPlan;
  if (!plan) return undefined;

  const expiresAt = time(plan.expiresAt);
  if (expiresAt !== undefined && expiresAt <= now) return undefined;

  const limit = account.limits.find(candidate => candidate.id === plan.limitId);
  const plannedAt = time(plan.plannedAt);
  const reading: Reading = {
    state: plan.state,
    hold: plan.hold,
    kind: kindOf(plan),
    window: windowName(limit),
    limitId: plan.limitId,
    used: limit?.usedFraction,
    full: plan.spendAtUsed === undefined ? undefined : formatPercent(plan.spendAtUsed),
    minUsed: plan.minUsed,
    resetsAt: time(plan.resetsAt),
    fillBy: time(plan.fillBy),
    spendBy: time(plan.spendBy),
    lostBy: time(plan.lostBy),
    expiresAt,
    old: plannedAt !== undefined && now - plannedAt > OLD_PLAN_MS ? now - plannedAt : undefined,
  };

  if (plan.state === 'next-window' && reading.resetsAt !== undefined && reading.resetsAt <= now) {
    // The week ended since: the next one is being filled. Its own end is not known yet.
    return { ...reading, state: 'filling', used: undefined, resetsAt: undefined };
  }
  if (plan.state === 'filling' && reading.used !== undefined) {
    const late = reading.spendBy !== undefined && reading.spendBy <= now;
    const enough = reading.used >= (reading.minUsed ?? 0);
    if ((plan.spendAtUsed !== undefined && reading.used >= plan.spendAtUsed) || (late && enough)) {
      return { ...reading, state: 'due' };
    }
    if (late) return { ...reading, state: 'held', hold: 'low-usage' };
  }
  return reading;
}

/** Why a reset is held, after "held: ". */
function holdWords(reading: Reading, account: Account, now: number): string {
  switch (reading.hold) {
    case 'cooldown': {
      const until = time(account.resets?.cooldownUntil);
      return until !== undefined && until > now ? `cooling down for ${formatShort(until - now)}` : 'cooling down';
    }
    case 'retrying':
      return 'the last try failed, it will try again';
    case 'attempted':
      return 'already tried once';
    case 'low-usage':
      return reading.minUsed === undefined
        ? `too little of the ${reading.window} is used`
        : `needs ${formatPercent(reading.minUsed)} of the ${reading.window} used`;
    case 'old-usage':
      return 'its usage is out of date';
    case 'turned-off':
      return 'spending it is turned off in the gateway';
    case 'not-covered':
      return 'a limit it does not clear is spent';
    case 'not-needed':
      return 'it can only be spent on a spent limit';
    case 'not-expiring':
      return 'it is not about to expire';
    case 'reserve':
      return 'kept in reserve';
    case 'unusable':
      return 'the provider will not spend it yet';
    case 'other':
    case undefined:
      return 'the gateway is not spending it now';
  }
}

/** Whether the gateway picks the account before its siblings now, by its own ranking. */
function isFirst(account: Account): boolean {
  return account.priority?.rank === 1;
}

function isBlocked(account: Account, now: number): boolean {
  const until = time(account.blockedUntil);
  return until !== undefined && until > now;
}

/** The last reset the gateway spent for an account, while it is recent. */
function recentlySpent(account: Account, now: number): { kind: string; at: number; used?: number } | undefined {
  const spent = account.resetSpent;
  const at = time(spent?.at);
  if (!spent || at === undefined || now - at > SPENT_MS) return undefined;
  return { kind: kindOf(spent), at, used: spent.used };
}

/** What the gateway plans for an account's saved reset, or last did, on one line. */
export interface PlanLine {
  text: string;
  /** How old the plan is, when it is old enough to say. */
  old?: number;
  /** The limit whose own reset the line already gives. */
  resetOf?: string;
}

/**
 * When the gateway starts to prefer an account so its window is full before its
 * saved reset is lost: once its window has reset, and any block has lifted.
 * It climbs the order before that, and several accounts can be preferred at once.
 */
function priorityFrom(reading: Reading, account: Account, now: number): number {
  const reset = reading.state === 'next-window' ? (reading.resetsAt ?? now) : now;
  return Math.max(reading.fillBy ?? now, reset, isBlocked(account, now) ? Date.parse(account.blockedUntil ?? '') : now);
}

function lineOf(reading: Reading, account: Account, now: number): PlanLine {
  const { kind, window, full, old, resetsAt } = reading;
  const to = full === undefined ? '' : ` to ${full}`;

  switch (reading.state) {
    case 'due':
      return { text: `About to spend its ${kind}`, old };
    case 'held':
      return { text: `${sentence(kind)} held: ${holdWords(reading, account, now)}`, old };
    case 'next-window':
    case 'filling':
      break;
  }
  if (account.paused) {
    // A pause stops traffic, not the sweep: what is used now is what it is judged by.
    const enough = reading.state === 'filling' && (reading.used ?? 0) >= (reading.minUsed ?? 0);
    if (!enough) return { text: `Paused: its ${kind} is wasted unless it is resumed`, old };
    const by = reading.spendBy === undefined ? '' : ` in ${formatShort(reading.spendBy - now)}`;
    return { text: `Paused, but still spends its ${kind}${by}`, old };
  }
  if (reading.state === 'next-window') {
    const from = priorityFrom(reading, account, now);
    if (resetsAt !== undefined && from > resetsAt) {
      return { text: `Priority in ${formatShort(from - now)}, after its ${window} resets, to spend its ${kind}`, old };
    }
    const when = resetsAt === undefined ? '' : ` in ${formatShort(resetsAt - now)}`;
    return {
      text: `Priority once its ${window} resets${when}, to spend its ${kind}`,
      old,
      resetOf: reading.limitId,
    };
  }
  if (isBlocked(account, now)) return { text: `Fills${to} once unblocked, then spends its ${kind}`, old };
  const from = priorityFrom(reading, account, now);
  const turn = isFirst(account) ? 'First now' : from > now ? `Priority in ${formatShort(from - now)}` : 'Priority now';
  return { text: `${turn}, to fill and spend its ${kind}`, old };
}

/**
 * The plan for an account's saved reset in one line, or the reset the gateway
 * just spent when it plans no other: "Priority now, to fill and spend its full
 * reset". Undefined when there is neither.
 */
export function planLine(account: Account, now: number): PlanLine | undefined {
  const reading = read(account, now);
  if (reading) return lineOf(reading, account, now);

  const spent = recentlySpent(account, now);
  return spent && { text: `Spent its ${spent.kind} ${formatShort(now - spent.at)} ago` };
}

/**
 * Whether the gateway is on its way to spend the planned reset by itself, so
 * it is no trouble. Not when it is held, when the account is paused with too
 * little used to spend it on, or when the plan is too old to stand on.
 */
export function planOnTrack(account: Account, now: number): boolean {
  const reading = read(account, now);
  if (!reading || reading.state === 'held' || reading.old !== undefined) return false;
  return !account.paused || (reading.state !== 'next-window' && (reading.used ?? 0) >= (reading.minUsed ?? 0));
}

/** Whether a limit's saved reset is on its way to be spent in the window under way, so the limit does not run out first. */
export function refillsFirst(account: Account, limitId: string | undefined, now: number): boolean {
  const reading = read(account, now);
  return (
    planOnTrack(account, now) &&
    (reading?.state === 'filling' || reading?.state === 'due') &&
    reading.limitId === limitId
  );
}

/** When the gateway starts to prefer the account, for the lane; undefined when it does by now, or at its reset. */
export function priorityMark(account: Account, now: number): { at: number; text: string } | undefined {
  const reading = read(account, now);
  if (!reading || account.paused || !planOnTrack(account, now) || reading.state === 'due') return undefined;
  if (reading.state === 'filling' && isFirst(account)) return undefined;
  const at = priorityFrom(reading, account, now);
  return at > now && at !== reading.resetsAt ? { at, text: `priority in ${formatShort(at - now)}` } : undefined;
}

/** The latest moment a reset on its way is spent, for the lane; undefined once that has come. */
export function planMark(account: Account, now: number): { at: number; text: string } | undefined {
  const reading = read(account, now);
  if (!reading || !planOnTrack(account, now) || reading.state === 'due') return undefined;
  if (reading.spendBy === undefined || reading.spendBy <= now) return undefined;
  return { at: reading.spendBy, text: `${reading.kind} within ${formatShort(reading.spendBy - now)}` };
}

/** One step of what happens to an account's saved reset. */
export interface PlanStep {
  /** Behind us, under way, or still to come. */
  state: 'done' | 'now' | 'next';
  title: string;
  note?: string;
  /** When: at `at`, or by then at the latest. */
  at?: number;
  by?: boolean;
}

function spendStep(reading: Reading): PlanStep {
  const { kind, window, full, minUsed, spendBy } = reading;
  const when = full === undefined ? `Once the ${window} is full` : `When the ${window} is about ${full} full`;
  const least = minUsed === undefined ? '' : `, if at least ${formatPercent(minUsed)} is used`;
  return {
    state: 'next',
    title: `${sentence(kind)} spent`,
    note: spendBy === undefined ? `${when}.` : `${when}; at the latest by this time${least}.`,
    at: spendBy,
    by: true,
  };
}

function fillStep(reading: Reading, account: Account, now: number): PlanStep {
  const { window, used, full, fillBy } = reading;
  const target = `the ${window}${full === undefined ? '' : ` to ${full}`}`;
  const waiting = `Waiting to fill ${target}`;
  const title = `Filling ${target}`;
  const share = used === undefined ? '' : `At ${formatPercent(used)} now. `;

  if (account.paused) {
    return { state: 'now', title: waiting, note: `${share}Paused: the gateway sends it nothing until it is resumed.` };
  }
  if (isBlocked(account, now)) {
    const left = formatShort(Date.parse(account.blockedUntil ?? '') - now);
    return { state: 'now', title: waiting, note: `${share}Blocked for ${left}; it fills after that.` };
  }
  const turn =
    fillBy !== undefined && fillBy > now
      ? 'The gateway picks it sooner as its priority nears.'
      : isFirst(account)
        ? 'The gateway picks it first now.'
        : 'It has priority, as may others in the same hurry.';
  return { state: 'now', title, note: `${share}${turn}` };
}

/** The moment the gateway starts to prefer the account, while that is ahead. */
function priorityStep(reading: Reading, account: Account, now: number): PlanStep[] {
  const { full, resetsAt } = reading;
  const from = priorityFrom(reading, account, now);
  if (from <= now || (reading.state !== 'next-window' && (isFirst(account) || isBlocked(account, now)))) return [];
  const until = `until about ${full ?? '100%'} full`;
  const note = account.paused
    ? 'Only once resumed: it is paused.'
    : from === resetsAt
      ? `The gateway prefers it from the moment it resets, ${until}.`
      : `The gateway prefers it from then, ${until}.`;
  return [{ state: 'next', title: 'Gets priority', note, at: from === resetsAt ? undefined : from }];
}

/** The dated ends of a plan, in the order they come. */
function endSteps(reading: Reading, now: number): PlanStep[] {
  const { kind, window, resetsAt, lostBy, expiresAt, state } = reading;
  const ends: (PlanStep & { at: number })[] = [];
  if (state !== 'next-window' && resetsAt !== undefined && resetsAt > now) {
    const note = state === 'held' ? undefined : 'What the spent reset gives back lasts until then.';
    ends.push({ state: 'next', title: `${sentence(window)} resets on its own`, note, at: resetsAt });
  }
  if (state === 'due') return ends;
  if (lostBy !== undefined && lostBy > now && (expiresAt === undefined || lostBy < expiresAt)) {
    const title = `${sentence(kind)} kept for the next ${window}`;
    ends.push({ state: 'next', title, note: 'If still unspent: it gives back more there.', at: lostBy });
  }
  if (expiresAt !== undefined) {
    ends.push({
      state: 'next',
      title: `${sentence(kind)} expires`,
      note: 'Unspent by then, it is lost.',
      at: expiresAt,
    });
  }
  return ends.sort((a, b) => a.at - b.at);
}

/**
 * What happens next to an account's saved reset, step by step: the reset just
 * spent, if any, then where the plan stands, then what follows. Empty when the
 * gateway plans nothing and spent nothing lately.
 */
export function planSteps(account: Account, now: number): PlanStep[] {
  const reading = read(account, now);
  const spent = recentlySpent(account, now);
  const steps: PlanStep[] = [];

  if (spent) {
    const note = spent.used === undefined ? undefined : `At ${formatPercent(spent.used)} used.`;
    steps.push({ state: 'done', title: `${sentence(spent.kind)} spent`, note, at: spent.at });
  }

  if (!reading) {
    const model = account.resetSpent?.scope === 'model' ? account.resetSpent.model : undefined;
    const limit =
      account.limits.find(candidate => model !== undefined && candidate.label.includes(`(${model})`)) ??
      primaryLimit(account.limits);
    const resetsAt = time(limit?.resetsAt);
    if (spent && resetsAt !== undefined && resetsAt > now) {
      const title = `${sentence(windowName(limit))} resets on its own`;
      steps.push({ state: 'now', title, note: 'What the reset gave back lasts until then.', at: resetsAt });
    }
    return steps;
  }

  const { kind, window, resetsAt } = reading;
  switch (reading.state) {
    case 'due':
      steps.push({
        state: 'now',
        title: `${sentence(kind)} about to be spent`,
        note: 'On one of the next sweeps, a few minutes apart.',
      });
      break;
    case 'held':
      steps.push({
        state: 'now',
        title: `${sentence(kind)} held`,
        note: `${sentence(holdWords(reading, account, now))}.`,
      });
      break;
    case 'filling':
      steps.push(fillStep(reading, account, now), ...priorityStep(reading, account, now), spendStep(reading));
      break;
    case 'next-window':
      steps.push(
        {
          state: 'now',
          title: `${sentence(window)} resets on its own`,
          note: 'The saved reset is not spent before that.',
          at: resetsAt,
        },
        ...priorityStep(reading, account, now),
        spendStep(reading)
      );
  }
  return [...steps, ...endSteps(reading, now)];
}

/** One account's planned reset in the fleet's list. */
export interface PlannedEntry {
  account: Account;
  line: string;
  /** What the time column says: "by 25 Dec, 01:59", "about now", "expires 25 Dec, 07:59". */
  when: string;
  at: number;
}

/** Every account's planned reset, the one with the earliest latest moment first. */
export function plannedResets(accounts: readonly Account[], now: number): PlannedEntry[] {
  return accounts
    .flatMap((account): PlannedEntry[] => {
      const reading = read(account, now);
      if (!reading) return [];
      const line = lineOf(reading, account, now).text;
      if (reading.state === 'due') return [{ account, line, when: 'about now', at: now }];
      if (reading.state !== 'held' && reading.spendBy !== undefined) {
        return [{ account, line, when: `by ${formatDateTime(reading.spendBy)}`, at: reading.spendBy }];
      }
      const at = reading.expiresAt;
      return [
        { account, line, when: at === undefined ? 'no date' : `expires ${formatDateTime(at)}`, at: at ?? Infinity },
      ];
    })
    .sort((a, b) => a.at - b.at);
}

/** How old the gateway's plan is, when it is old enough to say. */
export function planAge(accounts: readonly Account[], now: number): number | undefined {
  return accounts.map(account => read(account, now)?.old).find(old => old !== undefined);
}
