import type { ThreadRequest } from '@/api';

export interface ThreadRequestsProps {
  /** The conversation's newest requests, oldest first. */
  requests: readonly ThreadRequest[];

  /**
   * Whether the first of them is the conversation's first, so its start is
   * no restart. False when older requests were left out.
   */
  fromStart: boolean;
}
