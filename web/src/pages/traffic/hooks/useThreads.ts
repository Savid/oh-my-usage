import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ListThreadsError, ThreadList } from '@/api';
import { listThreadsOptions } from '@/api/@tanstack/react-query.gen';

/**
 * How often the conversations are refetched. The event stream does not carry
 * them; the daemon reads the gateway's log every few seconds.
 */
const REFRESH_MS = 30_000;

/** The conversations clients named over the last week, from the gateway's request log. */
export function useThreads(): UseQueryResult<ThreadList, ListThreadsError> {
  return useQuery({ ...listThreadsOptions(), refetchInterval: REFRESH_MS });
}
