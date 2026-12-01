import type { ThreadRequest } from '@/api';

export interface ThreadRequestsProps {
  /** The requests to list, in the order to list them. */
  requests: readonly ThreadRequest[];
}
