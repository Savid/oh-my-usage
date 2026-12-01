import { describe, expect, it } from 'vitest';
import { NOW_MS } from '@/test-utils/time';
import { clipPath, midnights, timelineSpan, valueAlong } from './timeline';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('timelineSpan', () => {
  it('reaches half as far ahead as behind, on one scale, so now sits two thirds across', () => {
    const span = timelineSpan(NOW_MS - 7 * DAY, NOW_MS);
    expect(span).toEqual({ start: NOW_MS - 7 * DAY, end: NOW_MS + 3.5 * DAY });
    expect((NOW_MS - span.start) / (span.end - span.start)).toBeCloseTo(2 / 3);
  });

  it('never starts after now', () => {
    expect(timelineSpan(NOW_MS + HOUR, NOW_MS)).toEqual({ start: NOW_MS, end: NOW_MS });
  });
});

describe('clipPath', () => {
  const points = [
    { time: 0, value: 0 },
    { time: 10, value: 1 },
    { time: 20, value: 0 },
  ];

  it('stops a path at the edge, on its line', () => {
    expect(clipPath(points, 5)).toEqual([
      { time: 0, value: 0 },
      { time: 5, value: 0.5 },
    ]);
    expect(clipPath(points, 10)).toEqual(points.slice(0, 2));
    expect(clipPath(points, 30)).toEqual(points);
  });
});

describe('valueAlong', () => {
  const points = [
    { time: 0, value: 0 },
    { time: 10, value: 1 },
    { time: 10, value: 0 },
    { time: 20, value: 0.5 },
  ];

  it('reads between points, the later of two at one moment', () => {
    expect(valueAlong(points, 5)).toBe(0.5);
    expect(valueAlong(points, 10)).toBe(0);
    expect(valueAlong(points, 15)).toBe(0.25);
    expect(valueAlong(points, 20)).toBe(0.5);
  });

  it('says nothing outside the path', () => {
    expect(valueAlong(points, -1)).toBeUndefined();
    expect(valueAlong(points, 21)).toBeUndefined();
    expect(valueAlong([], 0)).toBeUndefined();
  });
});

describe('midnights', () => {
  it('lists each local midnight inside the span', () => {
    const days = midnights(NOW_MS, NOW_MS + 3 * DAY);
    expect(days).toHaveLength(3);
    for (const day of days) expect(new Date(day).getHours()).toBe(0);
  });
});
