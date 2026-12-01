import type { JSX } from 'react';
import { formatCount, formatTime, formatUsd } from '@/lib/format';
import { isCacheMiss } from '@/lib/sessions';
import type { SessionMissesProps } from './SessionMisses.types';

/**
 * The requests that missed the cache, the largest write first: those that
 * started the session over, and those that went on yet wrote much of their
 * context again. Each says when, which model, how it missed, what it wrote,
 * as a bar against the largest, and what it cost.
 */
export function SessionMisses({ requests, limit = 5 }: SessionMissesProps): JSX.Element {
  const misses = requests
    .map((request, index) => ({ request, index }))
    .filter(entry => isCacheMiss(entry.request))
    .sort((a, b) => b.request.usage.cacheWriteTokens - a.request.usage.cacheWriteTokens);
  const listed = misses.slice(0, limit);
  const largest = listed[0]?.request.usage.cacheWriteTokens ?? 0;

  if (listed.length === 0) {
    return <p className="text-caption text-muted">No request missed the cache: each went on from the one before.</p>;
  }

  return (
    <ol className="flex flex-col">
      {listed.map(({ request, index }) => (
        <li
          key={request.requestId}
          title={request.requestId}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0"
        >
          <span className="w-10 text-caption text-muted tabular-nums">#{index + 1}</span>
          <span className="w-16 text-caption tabular-nums">{formatTime(Date.parse(request.startedAt))}</span>
          <span className="flex w-64 min-w-0 items-center gap-2 text-caption">
            <span className="shrink-0 text-warn">
              <span aria-hidden="true">▲ </span>
              {request.restart ? 'started over' : 'cache miss'}
            </span>
            <span className="truncate text-muted">{request.model}</span>
          </span>
          <span className="flex min-w-32 flex-1 items-center gap-2">
            <svg aria-hidden="true" viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1.5 w-full">
              <rect width="100" height="1" className="fill-raised" />
              <rect
                width={largest > 0 ? (request.usage.cacheWriteTokens / largest) * 100 : 0}
                height="1"
                className="fill-warn"
              />
            </svg>
            <span className="w-12 text-right text-caption font-semibold tabular-nums">
              {formatCount(request.usage.cacheWriteTokens)}
            </span>
          </span>
          <span className="w-14 text-right text-caption font-semibold tabular-nums">
            {formatUsd(request.usage.costUsd)}
          </span>
        </li>
      ))}
      {misses.length > listed.length && (
        <li className="pt-2 text-micro text-muted">
          {misses.length - listed.length} more {misses.length - listed.length === 1 ? 'miss' : 'misses'} in the requests
          below.
        </li>
      )}
    </ol>
  );
}
