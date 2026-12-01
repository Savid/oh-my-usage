import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import type { SessionSummary } from '@/api';
import { SortHeader } from '@/components/Data/SortHeader';
import { useSort, type SortColumn } from '@/hooks/useSort';
import { formatAge, formatCount, formatPercent, formatUsd } from '@/lib/format';
import { cacheHitRate, shortSessionId, sessionRoutable, sessionSourceName } from '@/lib/sessions';
import type { TrafficSessionsProps } from './TrafficSessions.types';

type Column = 'session' | 'last' | 'requests' | 'peak' | 'hit' | 'writes' | 'restarts' | 'cost';

/** Each column, what it sorts by, and which way first: names A to Z, the rest the latest or most first. */
const COLUMNS: Record<Column, SortColumn<SessionSummary> & { name: string; figure?: boolean }> = {
  session: { name: 'Session', value: session => session.sessionId, first: 'ascending' },
  last: { name: 'Last', value: session => Date.parse(session.lastAt) },
  requests: { name: 'Requests', value: session => session.counts.requests, figure: true },
  peak: { name: 'Peak context', value: session => session.peakContextTokens, figure: true },
  // The worst first: the least read from the cache.
  hit: { name: 'Cache hit', value: session => cacheHitRate(session.counts) ?? 1, first: 'ascending', figure: true },
  writes: { name: 'Cache write', value: session => session.counts.cacheWriteTokens, figure: true },
  restarts: { name: 'Restarts', value: session => session.restarts, figure: true },
  cost: { name: 'API value', value: session => session.counts.costUsd, figure: true },
};

/** Below this share read from the cache, a session is writing its context again and again. */
const LOW_HIT_RATE = 0.8;

/**
 * The conversations clients named over the last week (Amp threads, Claude
 * Code sessions), the most recent first or sorted by any column, its header
 * picked, to find the costly, the largest or those that miss the cache: what each cost, how large it
 * grew, how much of its context the cache served, and how often it
 * started over at the provider, which on Anthropic writes its whole history
 * to the cache again. Each leads to its requests. Read from the gateway's
 * request log, which a stock omp gateway does not keep.
 */
export function TrafficSessions({ list, pending, failed, now }: TrafficSessionsProps): JSX.Element {
  const sort = useSort(list?.sessions ?? [], COLUMNS, 'last');

  if (pending) {
    return (
      <p role="status" className="text-caption text-muted">
        Loading the sessions…
      </p>
    );
  }

  if (!list) {
    return (
      <p role="alert" className="text-caption text-danger">
        Could not load the sessions.
      </p>
    );
  }

  if (!list.available) {
    return (
      <p className="text-caption text-muted">
        Sessions are read from the gateway&apos;s request log, and this gateway keeps none. An omp gateway with the
        omp-patches series serves one.
      </p>
    );
  }

  const top = Math.max(0, ...list.sessions.map(session => session.counts.costUsd));
  const sessions = sort.rows;
  const stale = failed || list.error !== undefined;

  return (
    <div className="flex flex-col gap-2">
      {stale && (
        <p role="status" className="text-caption text-warn">
          <span aria-hidden="true">▲ </span>
          {list.updatedAt ? `Read ${formatAge(list.updatedAt, now)} ago` : 'Not read yet'}
          {list.error ? `: ${list.error}` : ''}
        </p>
      )}
      {list.sessions.length === 0 ? (
        <p className="text-caption text-muted">No client named a session in the last 7 days.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-caption">
              <thead>
                <tr className="border-b border-border text-micro text-muted">
                  {(Object.keys(COLUMNS) as Column[]).map(key => (
                    <SortHeader
                      key={key}
                      direction={sort.direction(key)}
                      onSort={sort.sortBy(key)}
                      align={COLUMNS[key].figure ? 'end' : 'start'}
                      className={
                        COLUMNS[key].figure ? 'py-1 pl-4' : key === 'session' ? 'w-full py-1 pr-4' : 'py-1 pr-4'
                      }
                    >
                      {COLUMNS[key].name}
                    </SortHeader>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sessions.map(session => {
                  const { restarts } = session;
                  const hit = cacheHitRate(session.counts);
                  const lowHit = hit !== undefined && hit < LOW_HIT_RATE && session.counts.requests > 1;
                  // Short on a narrow screen; whole where the screen is wide enough to give it room.
                  const short = (
                    <>
                      <span className="xl:hidden">{shortSessionId(session.sessionId)}</span>
                      <span className="hidden xl:inline">{session.sessionId}</span>
                    </>
                  );
                  return (
                    <tr key={`${session.source} ${session.sessionId}`} className="border-b border-border">
                      <th scope="row" className="py-1 pr-4 font-medium whitespace-nowrap">
                        {/* An id the daemon cannot address is shown, not linked. */}
                        {sessionRoutable(session.sessionId) ? (
                          <Link
                            to="/sessions/$source/$sessionId"
                            params={{ source: session.source, sessionId: session.sessionId }}
                            title={session.sessionId}
                            className="font-mono underline-offset-4 hover:underline"
                          >
                            {short}
                          </Link>
                        ) : (
                          <span title={session.sessionId} className="font-mono">
                            {short}
                          </span>
                        )}{' '}
                        <span className="text-muted">{sessionSourceName(session.source)}</span>
                      </th>
                      <td className="py-1 pr-4 whitespace-nowrap text-muted">{formatAge(session.lastAt, now)} ago</td>
                      <td className="py-1 pl-4 text-right tabular-nums">{formatCount(session.counts.requests)}</td>
                      <td className="py-1 pl-4 text-right tabular-nums">{formatCount(session.peakContextTokens)}</td>
                      <td className={clsx('py-1 pl-4 text-right tabular-nums', lowHit && 'text-warn')}>
                        {lowHit && <span aria-hidden="true">▲ </span>}
                        {hit === undefined ? '—' : formatPercent(hit)}
                      </td>
                      <td className="py-1 pl-4 text-right tabular-nums">
                        {formatCount(session.counts.cacheWriteTokens)}
                      </td>
                      <td className="py-1 pl-4 text-right tabular-nums">
                        {/* Starting over is the trouble here: say it with a mark as well as the colour. */}
                        {restarts > 0 ? (
                          <span
                            className="text-warn"
                            title={`Started over ${restarts === 1 ? 'once' : `${restarts} times`}`}
                          >
                            <span aria-hidden="true">▲ </span>
                            {restarts}
                          </span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td className="py-1 pl-4 tabular-nums">
                        <span className="flex items-center justify-end gap-2">
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 100 1"
                            preserveAspectRatio="none"
                            className="h-1.5 w-16 shrink-0"
                          >
                            <rect width="100" height="1" className="fill-raised" />
                            <rect
                              width={top > 0 ? Math.max(1, (session.counts.costUsd / top) * 100) : 0}
                              height="1"
                              className="fill-meter"
                            />
                          </svg>
                          <span className="w-16 text-right font-semibold">{formatUsd(session.counts.costUsd)}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {list.missedRequests > 0 && (
        <p className="text-micro text-muted">
          {formatCount(list.missedRequests)} requests left the gateway&apos;s log before they were read: they count in
          the traffic, not in any session.
        </p>
      )}
    </div>
  );
}
