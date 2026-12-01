import type { SparkPoint } from './sparkline';

/** The stretch of time every account's lane is drawn over, in milliseconds. */
export interface Span {
  start: number;
  end: number;
}

/** How much of the span lies ahead of now, against what lies behind: half, so now sits two thirds across. */
export const AHEAD_SHARE = 0.5;

/**
 * The one span every lane shares, on one time scale: from the start of the
 * history to now, and half as far again ahead, so the record takes two
 * thirds of the width and the forecast one. A reset, run-out or deadline
 * beyond the end is pointed at from the edge.
 */
export function timelineSpan(since: number, now: number): Span {
  const start = Math.min(since, now);
  return { start, end: now + (now - start) * AHEAD_SHARE };
}

/**
 * A path cut at a moment: the points before it, and one on the line where it
 * crosses, so a drawing clipped to the span stops cleanly at its edge.
 */
export function clipPath(points: readonly SparkPoint[], end: number): SparkPoint[] {
  const out: SparkPoint[] = [];
  for (const point of points) {
    if (point.time <= end) {
      out.push(point);
      continue;
    }
    const value = valueAlong(points, end);
    if (value !== undefined && (out.at(-1)?.time ?? -Infinity) < end) out.push({ time: end, value });
    break;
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
