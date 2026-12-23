import { http, HttpResponse } from 'msw';
import type { Account, AccountList, ForecastList, ResetPlan, SavedReset, UsageTrendList } from '@/api';
import { at } from '@/test-utils/time';
import { accountsFixture, seatFixture } from './accounts';
import { buildForecast, buildPlannedForecast } from './forecasts';

// One seat for each thing the gateway can plan for a saved reset. Every seat
// holds a full reset that expires in 38 hours, before a week would end on it.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const EXPIRES = 38 * HOUR;

const fullReset: SavedReset = {
  title: 'One full limit reset (September 2026)',
  program: 'cedar_ember',
  status: 'available',
  remainingCount: 1,
  usable: true,
  state: 'ready',
  scope: 'full',
  clears: ['anthropic:5h', 'anthropic:7d'],
  expiresAt: at(EXPIRES),
  planned: true,
};

/** A plan with the reset lost to its window `lostIn` from now: filled two days before, spent six hours before. */
function plan(state: ResetPlan['state'], resetsIn: number, lostIn = EXPIRES, over: Partial<ResetPlan> = {}): ResetPlan {
  return {
    state,
    scope: 'full',
    plannedAt: at(-2 * MINUTE),
    limitId: 'anthropic:7d',
    resetsAt: at(resetsIn),
    spendAtUsed: 0.98,
    minUsed: 0.25,
    fillBy: at(lostIn - 2 * DAY),
    spendBy: at(lostIn - 6 * HOUR),
    lostBy: at(lostIn),
    expiresAt: at(EXPIRES),
    ...over,
  };
}

/** Behind every seat that takes work. */
function last(reason: 'blocked' | 'paused', until?: string): Account['priority'] {
  return {
    ...seatFixture.priority!,
    position: 9,
    rank: undefined,
    standing: 'last',
    reason,
    blocked: true,
    blockedUntil: until,
  };
}

function seat(n: number, name: string, used: number, resetsIn: number, over: Partial<Account>): Account {
  return {
    ...seatFixture,
    id: `00000000000001a${n}`,
    email: `${name}@example.com`,
    orgName: 'Analytical Engines',
    limits: [
      { ...seatFixture.limits[0]!, usedFraction: 0.31, status: 'ok' },
      {
        id: 'anthropic:7d',
        label: 'Claude 7 Day',
        windowLabel: '7 Day',
        usedFraction: used,
        status: used >= 1 ? 'exhausted' : used >= 0.8 ? 'warning' : 'ok',
        resetsAt: at(resetsIn),
        windowSeconds: 7 * 24 * 3600,
      },
    ],
    resets: { available: 1, usable: 1, soonestExpiresAt: at(EXPIRES), saved: [fullReset] },
    priority: { ...seatFixture.priority!, position: n, rank: n + 1, weekUsed: used },
    ...over,
  };
}

/** Its week is spent and ends by itself in 69 minutes; the reset waits for the next one. */
const nextWindow = seat(1, 'ada', 1, 69 * MINUTE, {
  priority: last('blocked', at(69 * MINUTE)),
  blockedUntil: at(69 * MINUTE),
  blocks: [{ scope: 'anthropic:7d', until: at(69 * MINUTE) }],
  resetPlan: plan('next-window', 69 * MINUTE),
});

/** Being filled, past the moment it should have been full by: the gateway's first pick. */
const fillingFirst = seat(0, 'grace', 0.62, 5 * DAY, {
  id: '00000000000001a2',
  resetPlan: plan('filling', 5 * DAY),
});

/** Being filled with time in hand: its reset outlasts the week by less than the week has left. */
const filling = seat(3, 'katherine', 0.34, 3 * DAY, {
  resets: { available: 1, usable: 1, saved: [{ ...fullReset, expiresAt: at(4 * DAY) }] },
  resetPlan: plan('filling', 3 * DAY, 2.5 * DAY, { fillBy: at(12 * HOUR), expiresAt: at(4 * DAY) }),
});

const due = seat(4, 'hedy', 0.98, 3 * DAY, { resetPlan: plan('due', 3 * DAY) });

/** On the provider's cooldown: not spent now, and lost if that does not end in time. */
const held = seat(5, 'joan', 0.71, 3 * DAY, {
  resets: {
    available: 1,
    usable: 0,
    cooldownUntil: at(5 * HOUR),
    saved: [{ ...fullReset, state: 'cooldown' }],
  },
  resetPlan: plan('held', 3 * DAY, EXPIRES, { hold: 'cooldown' }),
});

const paused = seat(6, 'ida', 0.4, 4 * DAY, {
  paused: true,
  priority: last('paused'),
  resetPlan: plan('filling', 4 * DAY),
});

const blocked = seat(7, 'mary', 0.55, 4 * DAY, {
  priority: last('blocked', at(2 * HOUR)),
  blockedUntil: at(2 * HOUR),
  blocks: [{ scope: 'anthropic:5h', until: at(2 * HOUR) }],
  resetPlan: plan('filling', 4 * DAY),
});

/** Spent twelve minutes ago: the week is fresh, and ends when it would have. */
const spent = seat(8, 'annie', 0.03, 2 * DAY + 5 * HOUR, {
  resets: { available: 0, usable: 0 },
  resetSpent: { at: at(-12 * MINUTE), scope: 'full', used: 0.98 },
});

/** The gateway has not planned for 22 minutes. */
const old = seat(9, 'dorothy', 0.62, 5 * DAY, {
  resetPlan: plan('filling', 5 * DAY, EXPIRES, { plannedAt: at(-22 * MINUTE) }),
});

/** Two resets, the plan for the full one only, and a name longer than any row. */
const several = seat(2, 'wilhelmina.featherstonehaugh-cholmondeley.the.third', 0.62, 5 * DAY, {
  id: '00000000000001a0',
  resets: {
    available: 2,
    usable: 2,
    soonestExpiresAt: at(EXPIRES),
    saved: [
      fullReset,
      {
        title: 'New model launch: one Fable reset',
        state: 'ready',
        usable: true,
        scope: 'model',
        model: 'Fable',
        clears: ['anthropic:7d:fable'],
        expiresAt: at(80 * DAY),
      },
    ],
  },
  resetPlan: plan('filling', 5 * DAY),
});

/** A seat for each state of a saved reset's plan. */
export const resetPlanSeats = {
  nextWindow,
  fillingFirst,
  filling,
  due,
  held,
  paused,
  blocked,
  spent,
  old,
  several,
};

const { old: _old, ...fleet } = resetPlanSeats;

/** Each seat's week, climbing to where it stands; the one just spent fell from the top of it. */
export const resetPlanTrends: UsageTrendList['trends'] = Object.values(resetPlanSeats).map(account => {
  const now = account.limits[1]?.usedFraction ?? 0;
  const top = account.resetSpent ? 0.98 : now;
  return {
    accountId: account.id,
    limitId: 'anthropic:7d',
    points: Array.from({ length: 24 }, (_, step) => ({
      at: at((step - 24) * 6 * HOUR),
      usedFraction: Math.round(top * ((step + 1) / 24) ** 1.4 * 100) / 100,
    })),
  };
});

const week = (account: Account, perHour: number, resetsIn: number): Parameters<typeof buildForecast>[0] => ({
  accountId: account.id,
  limitId: 'anthropic:7d',
  used: account.limits[1]?.usedFraction ?? 0,
  perHour,
  resetsIn,
});

/** When the reset expiring in 38 hours is spent by at the latest. */
const LATEST = EXPIRES - 6 * HOUR;

/** Each seat's forecast, its planned reset spent when it fills or by its latest moment. */
const resetPlanForecasts: ForecastList = {
  forecasts: [
    buildPlannedForecast(week(nextWindow, 0.02, 7 * DAY + 69 * MINUTE), [
      [69 * MINUTE, 69 * MINUTE, 69 * MINUTE],
      [LATEST, LATEST, LATEST],
    ]),
    buildPlannedForecast(week(fillingFirst, 0.015, 5 * DAY), [[16 * HOUR, 24 * HOUR, LATEST]]),
    buildPlannedForecast(week(filling, 0.012, 3 * DAY), [[38 * HOUR, 53 * HOUR, 54 * HOUR]]),
    buildPlannedForecast(week(due, 0.01, 3 * DAY), [[5 * MINUTE, 5 * MINUTE, 5 * MINUTE]]),
    buildForecast(week(held, 0.002, 3 * DAY)),
    buildForecast(week(paused, 0, 4 * DAY)),
    buildPlannedForecast({ ...week(blocked, 0.015, 4 * DAY), heldFor: 2 * HOUR }, [[22 * HOUR, 29 * HOUR, LATEST]]),
    buildForecast(week(spent, 0.004, 2 * DAY + 5 * HOUR)),
    buildForecast(week(old, 0.002, 5 * DAY)),
    buildPlannedForecast(week(several, 0.015, 5 * DAY), [[16 * HOUR, 24 * HOUR, LATEST]]),
  ],
  pools: [
    {
      provider: 'anthropic',
      limitId: 'anthropic:7d',
      seats: 9,
      seatsLeftOut: 0,
      horizonSeconds: 7 * 24 * 3600,
      ahead: 0.66,
      wasted: { p10: 0.03, p50: 0.08, p90: 0.15 },
    },
  ],
  skipped: [],
};

/** MSW handlers for a fleet with a seat in each state, its plan current, and their history. */
export const resetPlansHandlers = [
  http.get('/api/v1/accounts', () =>
    HttpResponse.json({ ...accountsFixture, accounts: Object.values(fleet) } satisfies AccountList)
  ),
  http.get('/api/v1/trends', () => HttpResponse.json({ trends: resetPlanTrends } satisfies UsageTrendList)),
  http.get('/api/v1/forecasts', () => HttpResponse.json(resetPlanForecasts)),
];
