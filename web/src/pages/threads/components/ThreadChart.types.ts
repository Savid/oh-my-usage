import type { ThreadRequest } from '@/api';

/** What the thread's chart draws: each request's context, each one's cost, or the cost so far. */
export type ThreadChartMetric = 'context' | 'cost' | 'spent';

export interface ThreadChartProps {
  /** The thread's requests, oldest first. */
  requests: readonly ThreadRequest[];

  /** What to draw. @default 'context' */
  metric?: ThreadChartMetric;

  /** Names the drawing to a screen reader. */
  label: string;
}
