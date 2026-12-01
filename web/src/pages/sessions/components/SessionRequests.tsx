import type { JSX } from 'react';
import clsx from 'clsx';
import type { SessionRequest } from '@/api';
import { SortHeader } from '@/components/Data/SortHeader';
import { useSort, type SortColumn } from '@/hooks/useSort';
import { formatCount, formatTime, formatUsd } from '@/lib/format';
import { contextTokens, isCacheMiss, requestContinuity } from '@/lib/sessions';
import type { SessionRequestsProps } from './SessionRequests.types';

type Column = 'started' | 'model' | 'went' | 'context' | 'read' | 'write' | 'output' | 'cost';

/** Each column, what it sorts by, and which way first: the newest first, words A to Z, figures most first. */
const COLUMNS: Record<Column, SortColumn<SessionRequest> & { name: string; figure?: boolean }> = {
  started: { name: 'Started', value: request => Date.parse(request.startedAt) },
  model: { name: 'Model', value: request => request.model, first: 'ascending' },
  went: { name: 'Went on', value: request => requestContinuity(request).label, first: 'ascending' },
  context: { name: 'Context', value: request => contextTokens(request.usage) },
  read: { name: 'Cache read', value: request => request.usage.cacheReadTokens, figure: true },
  write: { name: 'Cache write', value: request => request.usage.cacheWriteTokens, figure: true },
  output: { name: 'Output', value: request => request.usage.outputTokens, figure: true },
  cost: { name: 'API value', value: request => request.usage.costUsd, figure: true },
};

/** Stop reasons that end a turn as it should; anything else is named. */
const ORDINARY_ENDS = new Set(['stop', 'toolUse']);

/**
 * A conversation's requests one by one, in the order given or sorted by
 * any column, its header picked: when each started, the
 * model that answered, how it went on from the one before, its context as a
 * bar against the largest (read from the cache, uncached, written to it) and
 * what it used. A request that missed the cache is marked on a tinted line:
 * one that started the conversation over, or wrote much of its context
 * again; its cache write shows it.
 */
export function SessionRequests({ requests }: SessionRequestsProps): JSX.Element {
  // In the order given (the page gives the newest first) until a header is picked.
  const sort = useSort(requests, COLUMNS);
  if (requests.length === 0) {
    return <p className="text-caption text-muted">No request of this session is stored.</p>;
  }

  const peak = Math.max(1, ...requests.map(request => contextTokens(request.usage)));

  return (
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
                className={COLUMNS[key].figure ? 'py-1 pl-4' : 'py-1 pr-4'}
              >
                {COLUMNS[key].name}
              </SortHeader>
            ))}
          </tr>
        </thead>
        <tbody>
          {sort.rows.map(request => {
            const continuity = requestContinuity(request);
            const miss = isCacheMiss(request);
            const ended = !ORDINARY_ENDS.has(request.stopReason);
            const { cacheReadTokens, inputTokens, cacheWriteTokens } = request.usage;
            const scale = (tokens: number): number => (tokens / peak) * 100;
            return (
              <tr
                key={request.requestId}
                title={request.requestId}
                className={clsx('border-b border-border', miss && 'bg-warn-subtle')}
              >
                <th scope="row" className="py-1 pr-4 whitespace-nowrap tabular-nums">
                  {formatTime(Date.parse(request.startedAt))}
                </th>
                <td className="py-1 pr-4 whitespace-nowrap">
                  {request.model}
                  {request.model !== request.requestedModel && (
                    <span className="text-muted"> for {request.requestedModel}</span>
                  )}
                  {ended && <span className="text-danger"> · {request.stopReason}</span>}
                </td>
                <td className={clsx('py-1 pr-4 whitespace-nowrap', miss ? 'text-warn' : 'text-muted')}>
                  {miss && <span aria-hidden="true">▲ </span>}
                  {miss && !continuity.restart ? 'cache miss' : continuity.label}
                </td>
                <td className="py-1 pr-4">
                  {/* The context against the session's largest, as the cache saw it. */}
                  <span className="flex items-center gap-2">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 100 1"
                      preserveAspectRatio="none"
                      className="h-1.5 w-24 shrink-0"
                    >
                      <rect width="100" height="1" className="fill-raised" />
                      <rect width={scale(cacheReadTokens)} height="1" className="fill-meter" />
                      <rect
                        x={scale(cacheReadTokens)}
                        width={scale(inputTokens)}
                        height="1"
                        className="fill-series-3"
                      />
                      <rect
                        x={scale(cacheReadTokens + inputTokens)}
                        width={scale(cacheWriteTokens)}
                        height="1"
                        className="fill-warn"
                      />
                    </svg>
                    <span className="w-12 text-right tabular-nums">{formatCount(contextTokens(request.usage))}</span>
                  </span>
                </td>
                <td className="py-1 pl-4 text-right tabular-nums">{formatCount(cacheReadTokens)}</td>
                <td className={clsx('py-1 pl-4 text-right tabular-nums', miss && 'font-semibold text-warn')}>
                  {formatCount(cacheWriteTokens)}
                </td>
                <td className="py-1 pl-4 text-right tabular-nums">{formatCount(request.usage.outputTokens)}</td>
                <td className="py-1 pl-4 text-right font-semibold tabular-nums">{formatUsd(request.usage.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
