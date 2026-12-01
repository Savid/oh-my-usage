import { delay, http, HttpResponse } from 'msw';
import type { ForecastList, LimitForecast } from '@/api';
import { at } from '@/test-utils/time';

const HOUR = 3_600_000;

interface Shape {
  accountId: string;
  limitId: string;
  /** The share used now. */
  used: number;
  /** How fast it fills, a share an hour. */
  perHour: number;
  /** When it resets, in milliseconds from now; the path stops there or a week out. */
  resetsIn: number;
  /** How far back its history reaches, in weeks. */
  weeks?: number;
}

/**
 * A limit's forecast as the server shapes it: hourly from now at a steady
 * pace, the band widening with the root of the time ahead, to the reset or
 * a week out, ending where the p50 reaches 100%. `when` turns milliseconds
 * from now into a time, so a showcase can build against the real clock.
 */
export function buildForecast(shape: Shape, when: (ms: number) => string = at): LimitForecast {
  const { accountId, limitId, used, perHour, resetsIn, weeks = 4 } = shape;
  const end = Math.min(resetsIn, 7 * 24 * HOUR);
  const points: LimitForecast['points'] = [{ at: when(0), p10: used, p50: used, p90: used }];
  let runOutAt: string | undefined;

  for (let ms = HOUR; ms <= end + HOUR - 1; ms += HOUR) {
    const t = Math.min(ms, end);
    const hours = t / HOUR;
    const p50 = used + perHour * hours;
    const half = perHour * 2 * Math.sqrt(hours);
    if (p50 >= 1 && perHour > 0) {
      const out = ((1 - used) / perHour) * HOUR;
      runOutAt = when(out);
      points.push({ at: runOutAt, p10: Math.min(1, Math.max(used, 1 - half)), p50: 1, p90: 1 });
      break;
    }
    const round = (value: number): number => Math.round(Math.min(1, Math.max(used, value)) * 1000) / 1000;
    points.push({ at: when(t), p10: round(p50 - half), p50: round(p50), p90: round(p50 + half) });
  }

  return {
    accountId,
    limitId,
    basis: { kind: weeks >= 1 ? 'weekly' : 'recent', weeks, hours: Math.round(weeks * 7 * 24) },
    points,
    ...(runOutAt ? { runOutAt } : {}),
  };
}

/** Forecasts for the accounts fixture: the seat climbing, the paused seat level, the Codex seat running out. */
export const forecastsFixture: ForecastList = {
  forecasts: [
    buildForecast({
      accountId: '00000000000000a1',
      limitId: 'anthropic:7d',
      used: 0.76,
      perHour: 0.004,
      resetsIn: 21 * HOUR,
    }),
    buildForecast({
      accountId: '00000000000000a2',
      limitId: 'anthropic:7d',
      used: 0.19,
      perHour: 0,
      resetsIn: 33 * HOUR,
    }),
    buildForecast({
      accountId: '00000000000000c1',
      limitId: 'codex:7d',
      used: 0.66,
      perHour: 0.006,
      resetsIn: 110 * HOUR,
    }),
  ],
  pools: [
    {
      provider: 'anthropic',
      limitId: 'anthropic:7d',
      seats: 2,
      horizonSeconds: 7 * 24 * 3600,
      ahead: 0.52,
      wasted: { p10: 0.24, p50: 0.31, p90: 0.38 },
    },
    {
      provider: 'openai-codex',
      limitId: 'codex:7d',
      seats: 1,
      horizonSeconds: 7 * 24 * 3600,
      ahead: 1,
      wasted: { p10: 0, p50: 0, p90: 0.02 },
      runOutAt: at(57 * HOUR),
    },
  ],
  skipped: [],
};

const FORECASTS = '/api/v1/forecasts';

/** MSW handlers for GET /api/v1/forecasts. */
export const forecastsHandlers = {
  ok: http.get(FORECASTS, () => HttpResponse.json(forecastsFixture)),
  empty: http.get(FORECASTS, () => HttpResponse.json({ forecasts: [], pools: [], skipped: [] } satisfies ForecastList)),
  down: http.get(FORECASTS, () => new HttpResponse(null, { status: 502 })),
  pending: http.get(FORECASTS, async () => {
    await delay('infinite');
    return HttpResponse.json(forecastsFixture);
  }),
};
