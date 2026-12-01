import type { SessionRequest } from '@/api';

export interface SessionMissesProps {
  /** The session's requests, oldest first. */
  requests: readonly SessionRequest[];

  /** How many to list, the largest writes first. @default 5 */
  limit?: number;
}
