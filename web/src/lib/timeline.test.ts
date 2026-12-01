import { describe, expect, it } from 'vitest';
import { NOW_MS } from '@/test-utils/time';
import { midnights, projectWindow, timelineSpan, valueAlong } from './timeline';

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

describe('projectWindow', () => {
  const end = NOW_MS + 7 * DAY;

  it('rises at its pace to the reset, then drops to nothing', () => {
    const projection = projectWindow({ used: 0.5, now: NOW_MS, end, perHour: 0.01, resetsAt: NOW_MS + 20 * HOUR });
    expect(projection.spentAt).toBeUndefined();
    expect(projection.resetAt).toBe(NOW_MS + 20 * HOUR);
    expect(projection.points).toEqual([
      { time: NOW_MS, value: 0.5 },
      { time: NOW_MS + 20 * HOUR, value: 0.7 },
      { time: NOW_MS + 20 * HOUR, value: 0 },
      { time: end, value: 0 },
    ]);
  });

  it('flags when it runs out before it resets, and holds at the limit until then', () => {
    const projection = projectWindow({ used: 0.8, now: NOW_MS, end, perHour: 0.02, resetsAt: NOW_MS + 2 * DAY });
    expect(projection.spentAt).toBe(NOW_MS + 10 * HOUR);
    expect(projection.points.slice(0, 3)).toEqual([
      { time: NOW_MS, value: 0.8 },
      { time: NOW_MS + 10 * HOUR, value: 1 },
      { time: NOW_MS + 2 * DAY, value: 1 },
    ]);
  });

  it('holds level while paused', () => {
    const projection = projectWindow({
      used: 0.4,
      now: NOW_MS,
      end,
      perHour: 0.05,
      resetsAt: NOW_MS + DAY,
      heldUntil: Infinity,
    });
    expect(projection.spentAt).toBeUndefined();
    expect(projection.heldUntil).toBe(NOW_MS + DAY);
    expect(valueAlong(projection.points, NOW_MS + 12 * HOUR)).toBe(0.4);
  });

  it('resumes its pace once a block lifts', () => {
    const projection = projectWindow({
      used: 0.4,
      now: NOW_MS,
      end,
      perHour: 0.1,
      resetsAt: NOW_MS + DAY,
      heldUntil: NOW_MS + 2 * HOUR,
    });
    expect(projection.heldUntil).toBe(NOW_MS + 2 * HOUR);
    expect(projection.spentAt).toBe(NOW_MS + 8 * HOUR);
  });

  it('stays level without a pace, and runs to the edge when the reset is beyond it', () => {
    const projection = projectWindow({ used: 0.3, now: NOW_MS, end, resetsAt: end + DAY });
    expect(projection.resetAt).toBeUndefined();
    expect(projection.points).toEqual([
      { time: NOW_MS, value: 0.3 },
      { time: end, value: 0.3 },
    ]);
  });

  it('keeps a spent window at its limit until it resets', () => {
    const projection = projectWindow({ used: 1, now: NOW_MS, end, perHour: 0.1, resetsAt: NOW_MS + HOUR });
    expect(projection.spentAt).toBeUndefined();
    expect(valueAlong(projection.points, NOW_MS + HOUR / 2)).toBe(1);
    expect(valueAlong(projection.points, NOW_MS + 2 * HOUR)).toBe(0);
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
