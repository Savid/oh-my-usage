import type { SparkPoint } from './sparkline';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The stretch of time every account's lane is drawn over, in milliseconds. */
export interface Span {
  start: number;
  end: number;
}

/** The forecast side reaches at least a day ahead, so a calm fleet still has a future to draw. */
const MIN_AHEAD_MS = DAY;

/** And at most a week: a month's reset is pointed at from the edge, not drawn to scale. */
const MAX_AHEAD_MS = 7 * DAY;

/** Room after the furthest reset, so its marker and its words are clear of the edge. */
const AHEAD_ROOM = 1.12;

/**
 * The one span every lane shares: from the start of the history to just
 * past the furthest upcoming reset, kept between a day and a week ahead of
 * `now`. Resets that have passed are ignored.
 */
export function timelineSpan(since: number, now: number, resets: readonly number[]): Span {
  const furthest = Math.max(0, ...resets.map(reset => reset - now));
  const ahead = Math.min(MAX_AHEAD_MS, Math.max(MIN_AHEAD_MS, furthest * AHEAD_ROOM));
  return { start: Math.min(since, now), end: now + ahead };
}

export interface ProjectionInput {
  /** The share used now, 0 to 1. */
  used: number;
  /** The current time in milliseconds. */
  now: number;
  /** Where the drawing stops: the span's end. */
  end: number;
  /** How fast the window fills, as a share an hour; undefined when there is no pace to read. */
  perHour?: number;
  /** When the window resets, if known. */
  resetsAt?: number;
  /** Until when the account takes no traffic (paused or blocked); `Infinity` for a pause with no end. */
  heldUntil?: number;
}

/** Where a window is heading, as a path from now to the span's end. */
export interface Projection {
  /**
   * The path from `now`: level while the account is held, then rising at
   * its pace, level at 100% once spent, and down to nothing at the reset
   * (two points at the same moment), level at nothing to the end.
   */
  points: SparkPoint[];
  /** When it runs out at this pace, when that is before it resets and inside the span. */
  spentAt?: number;
  /** When it resets, when that is inside the span. */
  resetAt?: number;
  /** Until when it is held level, when that is after now; clipped to the reset and the span. */
  heldUntil?: number;
}

/**
 * Where a usage window is heading at its pace: up from where it stands
 * until it runs out or resets, whichever comes first; nothing gained while
 * it is held; and back to nothing at its reset. Without a pace it is drawn
 * level: usage within a window never falls before it resets.
 */
export function projectWindow({ used, now, end, perHour, resetsAt, heldUntil }: ProjectionInput): Projection {
  const points: SparkPoint[] = [{ time: now, value: used }];
  const out: Projection = { points };
  if (end <= now) return out;

  const until = Math.min(resetsAt !== undefined && resetsAt > now ? resetsAt : Infinity, end);
  let time = now;
  let value = used;

  if (heldUntil !== undefined && heldUntil > now) {
    time = Math.min(heldUntil, until);
    out.heldUntil = time;
    points.push({ time, value });
  }

  const rate = perHour ?? 0;
  if (time < until) {
    if (value < 1 && rate > 0) {
      const spent = time + ((1 - value) / rate) * HOUR;
      if (spent < until) {
        out.spentAt = spent;
        points.push({ time: spent, value: 1 });
        value = 1;
      } else {
        value += rate * ((until - time) / HOUR);
      }
    }
    points.push({ time: until, value });
  }

  if (resetsAt !== undefined && resetsAt > now && resetsAt <= end) {
    out.resetAt = resetsAt;
    points.push({ time: resetsAt, value: 0 });
    if (resetsAt < end) points.push({ time: end, value: 0 });
  }

  return out;
}

/**
 * The value of a path at a moment, read along its straight segments.
 * Where two points share a moment (a reset), the later one counts. Undefined
 * outside the path.
 */
export function valueAlong(points: readonly SparkPoint[], time: number): number | undefined {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || time < first.time || time > last.time) return undefined;

  let index = 0;
  while (index + 1 < points.length && points[index + 1]!.time <= time) index += 1;
  const from = points[index]!;
  const to = points[index + 1];
  if (!to || to.time === from.time) return from.value;
  return from.value + ((to.value - from.value) * (time - from.time)) / (to.time - from.time);
}

/** Each local midnight after `start` and before `end`. */
export function midnights(start: number, end: number): number[] {
  const out: number[] = [];
  const day = new Date(start);
  day.setHours(24, 0, 0, 0);
  while (day.getTime() < end) {
    out.push(day.getTime());
    day.setDate(day.getDate() + 1);
  }
  return out;
}
