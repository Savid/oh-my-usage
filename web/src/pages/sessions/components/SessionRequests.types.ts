import type { SessionRequest } from '@/api';

export interface SessionRequestsProps {
  /** The requests to list, in the order to list them. */
  requests: readonly SessionRequest[];
}
