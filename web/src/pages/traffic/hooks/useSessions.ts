import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ListSessionsError, SessionList } from '@/api';
import { listSessionsOptions } from '@/api/@tanstack/react-query.gen';

/**
 * How often the conversations are refetched. The event stream does not carry
 * them; the daemon reads the gateway's log every few seconds.
 */
const REFRESH_MS = 30_000;

/**
 * The conversations clients named over the last week, from the gateway's
 * request log; with `accountId`, only what that account answered of them.
 */
export function useSessions(accountId?: string): UseQueryResult<SessionList, ListSessionsError> {
  return useQuery({
    ...listSessionsOptions(accountId === undefined ? {} : { query: { accountId } }),
    refetchInterval: REFRESH_MS,
  });
}
