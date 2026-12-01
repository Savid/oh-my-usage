import type { SessionRequest } from '@/api';

/** What the session's chart draws: each request's context, each one's cost, or the cost so far. */
export type SessionChartMetric = 'context' | 'cost' | 'spent';

export interface SessionChartProps {
  /** The session's requests, oldest first. */
  requests: readonly SessionRequest[];

  /** What to draw. @default 'context' */
  metric?: SessionChartMetric;

  /** Names the drawing to a screen reader. */
  label: string;
}
