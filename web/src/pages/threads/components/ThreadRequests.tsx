import type { JSX } from 'react';
import clsx from 'clsx';
import { formatCount, formatTime, formatUsd } from '@/lib/format';
import { requestContinuity } from '@/lib/threads';
import type { ThreadRequestsProps } from './ThreadRequests.types';

const numberColumns = ['Input', 'Output', 'Cache read', 'Cache write', 'API value'];

/** Stop reasons that end a turn as it should; anything else is named. */
const ORDINARY_ENDS = new Set(['stop', 'toolUse']);

/**
 * A conversation's requests one by one, oldest first: when each started, the
 * model that answered, how it went on from the one before, and what it used.
 * A request that started the conversation over is marked: it wrote the whole
 * history to the cache again, and its cache write shows it.
 */
export function ThreadRequests({ requests, fromStart }: ThreadRequestsProps): JSX.Element {
  if (requests.length === 0) {
    return <p className="text-caption text-muted">No request of this thread is stored.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-caption">
        <thead>
          <tr className="border-b border-border text-micro tracking-caps text-muted uppercase">
            <th scope="col" className="py-1 pr-4 font-semibold">
              Started
            </th>
            <th scope="col" className="py-1 pr-4 font-semibold">
              Model
            </th>
            <th scope="col" className="py-1 pr-4 font-semibold">
              Went on
            </th>
            {numberColumns.map(column => (
              <th key={column} scope="col" className="py-1 pl-4 text-right font-semibold whitespace-nowrap">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {requests.map((request, index) => {
            const continuity = requestContinuity(request, fromStart && index === 0);
            const ended = !ORDINARY_ENDS.has(request.stopReason);
            return (
              <tr
                key={request.requestId}
                title={request.requestId}
                className={clsx('border-b border-border', continuity.restart && 'bg-warn-subtle')}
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
                <td className={clsx('py-1 pr-4 whitespace-nowrap', continuity.restart ? 'text-warn' : 'text-muted')}>
                  {continuity.restart && <span aria-hidden="true">▲ </span>}
                  {continuity.label}
                </td>
                <td className="py-1 pl-4 text-right tabular-nums">{formatCount(request.usage.inputTokens)}</td>
                <td className="py-1 pl-4 text-right tabular-nums">{formatCount(request.usage.outputTokens)}</td>
                <td className="py-1 pl-4 text-right tabular-nums">{formatCount(request.usage.cacheReadTokens)}</td>
                <td
                  className={clsx('py-1 pl-4 text-right tabular-nums', continuity.restart && 'font-semibold text-warn')}
                >
                  {formatCount(request.usage.cacheWriteTokens)}
                </td>
                <td className="py-1 pl-4 text-right font-semibold tabular-nums">{formatUsd(request.usage.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
