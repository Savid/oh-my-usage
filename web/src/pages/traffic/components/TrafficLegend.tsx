import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { GroupMark } from '@/components/Data/GroupMark';
import { formatCount, formatPercent, formatShare, formatUsd } from '@/lib/format';
import { sentTokens } from '@/lib/metrics';
import { cacheShare } from '@/lib/traffic';
import type { TrafficLegendProps } from './TrafficLegend.types';

const numberColumns = ['Requests', 'In', 'Out', 'Cached', 'API value'];

/**
 * The chart's legend as a table: each group on a line, costliest first, with
 * its mark, its requests, the tokens it sent and got back, the share the cache
 * served and what it cost against the whole. A group the chart draws on its
 * own can be picked to show it alone, and picked again to show all; one past
 * the top four is part of Other. A session leads to its page.
 */
export function TrafficLegend({ rows, noun, isolated, onIsolate }: TrafficLegendProps): JSX.Element {
  if (rows.length === 0) {
    return <p className="text-caption text-muted">Nothing passed in this stretch.</p>;
  }

  const whole = rows.reduce((sum, row) => sum + row.counts.costUsd, 0);
  const top = Math.max(0, ...rows.map(row => row.counts.costUsd));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-caption">
          <thead>
            <tr className="border-b border-border text-micro tracking-caps text-muted uppercase">
              <th scope="col" className="py-1 pr-4 font-semibold">
                {noun}
              </th>
              {numberColumns.map(column => (
                <th key={column} scope="col" className="py-1 pl-4 text-right font-semibold whitespace-nowrap">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ group, counts, drawn }) => {
              const alone = isolated === group.key;
              const cached = cacheShare(counts);
              const label = (
                <>
                  <GroupMark
                    group={drawn ? group : { ...group, other: true, tone: { ...group.tone, icon: 'text-muted' } }}
                  />
                  <span className="truncate font-medium">{group.name}</span>
                  {group.detail && <span className="shrink-0 text-muted"> {group.detail}</span>}
                </>
              );
              return (
                <tr
                  key={group.key + group.name}
                  className={clsx('border-b border-border', isolated !== undefined && !alone && 'text-muted')}
                >
                  <th scope="row" className="max-w-72 py-1 pr-4">
                    <span className="flex min-w-0 items-center gap-2">
                      {drawn ? (
                        <button
                          type="button"
                          aria-pressed={alone}
                          onClick={() => onIsolate(alone ? undefined : group.key)}
                          className="flex min-w-0 items-center gap-2 rounded-sm text-left hover:text-accent"
                        >
                          {label}
                        </button>
                      ) : (
                        <span className="flex min-w-0 items-center gap-2">{label}</span>
                      )}
                      {group.session && (
                        <Link
                          to="/sessions/$source/$sessionId"
                          params={group.session}
                          aria-label={`Open session ${group.name}`}
                          className="shrink-0 text-muted hover:text-accent"
                        >
                          <span aria-hidden="true">→</span>
                        </Link>
                      )}
                    </span>
                  </th>
                  <td className="py-1 pl-4 text-right tabular-nums">{formatCount(counts.requests)}</td>
                  <td className="py-1 pl-4 text-right tabular-nums">{formatCount(sentTokens(counts))}</td>
                  <td className="py-1 pl-4 text-right tabular-nums">{formatCount(counts.outputTokens)}</td>
                  <td className="py-1 pl-4 text-right tabular-nums">
                    {cached === undefined ? '—' : formatPercent(cached)}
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
                          width={top > 0 ? Math.max(1, (counts.costUsd / top) * 100) : 0}
                          height="1"
                          className={drawn ? group.tone.fill : 'fill-mono'}
                        />
                      </svg>
                      <span className="w-16 text-right font-semibold">{formatUsd(counts.costUsd)}</span>
                      <span className="w-10 text-right text-muted">{formatShare(counts.costUsd, whole)}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-micro text-muted">
        {isolated === undefined
          ? 'Pick one of the first four to draw it alone; the rest are drawn as Other.'
          : 'Drawing one alone: pick it again to draw them all.'}
      </p>
    </div>
  );
}
