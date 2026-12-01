import type { SparkPoint } from './sparkline';

const DAY = 24 * 3_600_000;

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
