import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { Breakdown, GetBreakdownError, GetBreakdownData } from '@/api';
import { getBreakdownOptions } from '@/api/@tanstack/react-query.gen';
import { DRAWN_GROUPS } from '@/lib/breakdown';

/** The stretches of time a breakdown covers. */
export type BreakdownRange = GetBreakdownData['query']['range'];

/** How often each stretch is read again: the live one with the gateway's readings, the rest less often. */
const REFRESH_MS: Record<BreakdownRange, number> = { live: 5000, hour: 30_000, day: 60_000, week: 120_000 };

/**
 * The gateway's request log over a stretch of time, by session or by client.
 * While a new stretch loads the last one stays on screen, but only when it is
 * grouped the same way: sessions are never drawn under clients' names. With
 * `idle`, it is read only now and then, to know whether the log is there.
 * With `accountId`, only the requests that account answered.
 */
export function useBreakdown(
  by: GetBreakdownData['query']['by'],
  range: BreakdownRange,
  idle = false,
  accountId?: string
): UseQueryResult<Breakdown, GetBreakdownError> {
  return useQuery({
    ...getBreakdownOptions({
      query: { by, range, top: DRAWN_GROUPS, ...(accountId === undefined ? {} : { accountId }) },
    }),
    refetchInterval: idle ? 120_000 : REFRESH_MS[range],
    placeholderData: (previous, previousQuery) => {
      const key = previousQuery?.queryKey[0] as { query?: { by?: string } } | undefined;
      return key?.query?.by === by ? previous : undefined;
    },
  });
}
