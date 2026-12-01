import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { formatAge, formatCount, formatUsd } from '@/lib/format';
import { shortThreadId, threadRoutable, threadSourceName } from '@/lib/threads';
import type { TrafficThreadsProps } from './TrafficThreads.types';

const numberColumns = ['Requests', 'Cache read', 'Cache write', 'Restarts', 'API value'];

/**
 * The conversations clients named over the last week (Amp threads, Claude
 * Code sessions), the most recent first: what each cost and how often it
 * started over at the provider, which on Anthropic writes its whole history
 * to the cache again. Each leads to its requests. Read from the gateway's
 * request log, which a stock omp gateway does not keep.
 */
export function TrafficThreads({ list, pending, failed, now }: TrafficThreadsProps): JSX.Element {
  if (pending) {
    return (
      <p role="status" className="text-caption text-muted">
        Loading the threads…
      </p>
    );
  }

  if (!list) {
    return (
      <p role="alert" className="text-caption text-danger">
        Could not load the threads.
      </p>
    );
  }

  if (!list.available) {
    return (
      <p className="text-caption text-muted">
        Threads are read from the gateway&apos;s request log, and this gateway keeps none. An omp gateway with the
        omp-patches series serves one.
      </p>
    );
  }

  const top = Math.max(0, ...list.threads.map(thread => thread.counts.costUsd));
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
      {list.threads.length === 0 ? (
        <p className="text-caption text-muted">No client named a thread in the last 7 days.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-caption">
            <thead>
              <tr className="border-b border-border text-micro tracking-caps text-muted uppercase">
                <th scope="col" className="py-1 pr-4 font-semibold">
                  Thread
                </th>
                <th scope="col" className="py-1 pr-4 font-semibold">
                  Last
                </th>
                {numberColumns.map(column => (
                  <th key={column} scope="col" className="py-1 pl-4 text-right font-semibold whitespace-nowrap">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.threads.map(thread => {
                const { restarts } = thread;
                const short = shortThreadId(thread.threadId);
                return (
                  <tr key={`${thread.source} ${thread.threadId}`} className="border-b border-border">
                    <th scope="row" className="py-1 pr-4 font-medium whitespace-nowrap">
                      {/* An id the daemon cannot address is shown, not linked. */}
                      {threadRoutable(thread.threadId) ? (
                        <Link
                          to="/threads/$source/$threadId"
                          params={{ source: thread.source, threadId: thread.threadId }}
                          title={thread.threadId}
                          className="font-mono underline-offset-4 hover:underline"
                        >
                          {short}
                        </Link>
                      ) : (
                        <span title={thread.threadId} className="font-mono">
                          {short}
                        </span>
                      )}{' '}
                      <span className="text-muted">{threadSourceName(thread.source)}</span>
                    </th>
                    <td className="py-1 pr-4 whitespace-nowrap text-muted">{formatAge(thread.lastAt, now)} ago</td>
                    <td className="py-1 pl-4 text-right tabular-nums">{formatCount(thread.counts.requests)}</td>
                    <td className="py-1 pl-4 text-right tabular-nums">{formatCount(thread.counts.cacheReadTokens)}</td>
                    <td className="py-1 pl-4 text-right tabular-nums">{formatCount(thread.counts.cacheWriteTokens)}</td>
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
                            width={top > 0 ? Math.max(1, (thread.counts.costUsd / top) * 100) : 0}
                            height="1"
                            className="fill-meter"
                          />
                        </svg>
                        <span className="w-16 text-right font-semibold">{formatUsd(thread.counts.costUsd)}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {list.missedRequests > 0 && (
        <p className="text-micro text-muted">
          {formatCount(list.missedRequests)} requests left the gateway&apos;s log before they were read: they count in
          the traffic, not in any thread.
        </p>
      )}
    </div>
  );
}
