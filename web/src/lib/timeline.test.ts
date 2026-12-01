import { describe, expect, it } from 'vitest';
import { NOW_MS } from '@/test-utils/time';
import { midnights, timelineSpan, valueAlong } from './timeline';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('timelineSpan', () => {
  it('runs from the history to just past the furthest reset', () => {
    const span = timelineSpan(NOW_MS - 7 * DAY, NOW_MS, [NOW_MS + 10 * HOUR, NOW_MS + 2 * DAY]);
    expect(span.start).toBe(NOW_MS - 7 * DAY);
    expect(span.end).toBeGreaterThan(NOW_MS + 2 * DAY);
    expect(span.end).toBeLessThan(NOW_MS + 3 * DAY);
  });

  it('reaches at least a day and at most a week ahead', () => {
    expect(timelineSpan(NOW_MS - DAY, NOW_MS, []).end).toBe(NOW_MS + DAY);
    expect(timelineSpan(NOW_MS - DAY, NOW_MS, [NOW_MS + HOUR]).end).toBe(NOW_MS + DAY);
    expect(timelineSpan(NOW_MS - DAY, NOW_MS, [NOW_MS + 30 * DAY]).end).toBe(NOW_MS + 7 * DAY);
  });

  it('ignores resets that have passed', () => {
    expect(timelineSpan(NOW_MS - DAY, NOW_MS, [NOW_MS - 5 * DAY]).end).toBe(NOW_MS + DAY);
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
