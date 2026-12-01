import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { BreakdownSpan, GetBreakdownSpanData, GetBreakdownSpanError } from '@/api';
import { getBreakdownSpanOptions } from '@/api/@tanstack/react-query.gen';

/** How long a stretch's groups are kept: it is in the past, so it only fills in with late requests. */
const FRESH_MS = 30_000;

/**
 * Every session or client in the gateway's request log over a stretch of
 * time, in milliseconds, as a chart reads it for the moment it is pinned at.
 * Nothing is read without a stretch. With `accountId`, only the requests
 * that account answered.
 */
export function useBreakdownSpan(
  by: GetBreakdownSpanData['query']['by'],
  span: { from: number; to: number } | undefined,
  accountId?: string
): UseQueryResult<BreakdownSpan, GetBreakdownSpanError> {
  const from = new Date(span?.from ?? 0).toISOString();
  const to = new Date(span?.to ?? 1).toISOString();
  return useQuery({
    ...getBreakdownSpanOptions({ query: { by, from, to, ...(accountId === undefined ? {} : { accountId }) } }),
    enabled: span !== undefined,
    staleTime: FRESH_MS,
  });
}
