import type { TrafficCounts } from '@/api';

export interface ThreadCacheProps {
  /** Every stored request of the thread, added up. */
  counts: TrafficCounts;

  /** Whether its requests went to Anthropic, whose cache rates the cost split is drawn at. */
  anthropic: boolean;
}
