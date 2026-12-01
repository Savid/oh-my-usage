import type { ThreadRequest } from '@/api';

export interface ThreadRequestsProps {
  /** The conversation's newest requests, oldest first. */
  requests: readonly ThreadRequest[];
}
