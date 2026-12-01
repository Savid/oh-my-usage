import type { TrafficCounts } from '@/api';

export interface SessionCacheProps {
  /** Every stored request of the session, added up. */
  counts: TrafficCounts;

  /** Whether its requests went to Anthropic, whose cache rates the cost split is drawn at. */
  anthropic: boolean;
}
