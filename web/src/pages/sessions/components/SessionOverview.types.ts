import type { SessionSummary } from '@/api';

export interface SessionOverviewProps {
  /** Every stored request of the session, added up. */
  summary: SessionSummary;

  /** The current time in ms, for how long ago it was last at work. */
  now: number;
}
