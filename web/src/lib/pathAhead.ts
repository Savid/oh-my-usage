import type { LimitForecast } from '@/api';
import type { SparkPoint } from './sparkline';

/** The server's forecast as the lane and the meters read it. */
export interface Ahead {
  /**
   * The p50 from now, dropping to nothing at the reset when the path ends
   * there, and where a planned saved reset is spent. One planned for the next
   * window runs on through it.
   */
  points: SparkPoint[];
  /** The band's edges, at the same moments as the path before any drop. */
  p90: SparkPoint[];
  p10: SparkPoint[];
  /** When the p50 runs out before the reset. */
  spentAt?: number;
  /** When the p90 runs out, if the p50 does not or does later. */
  mayRunOutAt?: number;
  /** The reset the path reaches, when it does, and the share it reaches it at. */
  resetAt?: number;
  atReset?: number;
  /** When a planned saved reset is likely spent, before the window's own reset. */
  refillAt?: number;
  /** What the forecast rests on, in a few words: `based on 3 wk`. */
  basis: string;
}

/** A forecast's path reaches the reset when it ends within a minute of it. */
const AT_RESET_MS = 60_000;

/** What a forecast rests on, in a few words. */
export function basisWords(forecast: LimitForecast): string {
  const { kind, weeks, hours } = forecast.basis;
  if (kind === 'weekly') return `based on ${Math.round(weeks)} wk`;
  if (kind === 'daily') return `based on ${Math.round(hours / 24)} d`;
  return `based on ${Math.round(hours)} h`;
}

/** A moment the forecast names, when it is still to come: a run-out already past is not a forecast. */
function upcoming(iso: string | undefined, now: number): number | undefined {
  const time = iso === undefined ? undefined : Date.parse(iso);
  return time !== undefined && time > now ? time : undefined;
}

/** Reads a forecast's path: where it reaches the window's reset, and where a planned saved reset drops it. */
export function ahead(forecast: LimitForecast, resetsAt: number | undefined, now: number): Ahead {
  const at = (point: LimitForecast['points'][number]): number => Date.parse(point.at);
  const points = forecast.points.map(point => ({ time: at(point), value: point.p50 }));
  const spentAt = upcoming(forecast.runOutAt, now);
  const reached =
    resetsAt !== undefined && spentAt === undefined
      ? points.find(point => Math.abs(point.time - resetsAt) <= AT_RESET_MS)
      : undefined;
  const resetAt = reached && resetsAt;
  // Two points at one moment, the later one lower: the share dropped there.
  const refillAt = points.find((point, index) => {
    const next = points[index + 1];
    return next?.time === point.time && next.value < point.value;
  })?.time;
  return {
    points: resetAt !== undefined && reached === points.at(-1) ? [...points, { time: resetAt, value: 0 }] : points,
    p90: forecast.points.map(point => ({ time: at(point), value: point.p90 })),
    p10: forecast.points.map(point => ({ time: at(point), value: point.p10 })),
    spentAt,
    mayRunOutAt: upcoming(forecast.mayRunOutAt, now),
    resetAt,
    atReset: reached?.value,
    refillAt:
      refillAt !== undefined && (resetsAt === undefined || refillAt < resetsAt - AT_RESET_MS) ? refillAt : undefined,
    basis: basisWords(forecast),
  };
}
