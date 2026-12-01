import type { ThreadRequest } from '@/api';

export interface ThreadMissesProps {
  /** The thread's requests, oldest first. */
  requests: readonly ThreadRequest[];

  /** How many to list, the largest writes first. @default 5 */
  limit?: number;
}
