import type { ThreadSummary } from '@/api';

export interface ThreadOverviewProps {
  /** Every stored request of the thread, added up. */
  summary: ThreadSummary;

  /** The current time in ms, for how long ago it was last at work. */
  now: number;
}
