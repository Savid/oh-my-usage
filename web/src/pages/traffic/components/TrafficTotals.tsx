import type { JSX } from 'react';
import { formatCount, formatPercent, formatUsd } from '@/lib/format';
import { cacheShare, tokensOf } from '@/lib/traffic';
import type { TrafficTotalsProps } from './TrafficTotals.types';

const titles = { hour: 'Last hour', day: '24 hours', week: '7 days' } as const;

/**
 * What the last hour, day and week came to, side by side on one line each:
 * the cost at API prices as the figure, then requests, tokens and the share
 * read from a cache. How it divides is the History panel's to say.
 */
export function TrafficTotals({ windows }: TrafficTotalsProps): JSX.Element {
  return (
    <dl className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {windows.map(window => {
        const cached = cacheShare(window.total);
        return (
          <div key={window.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
            <dt className="w-full text-micro tracking-caps text-muted uppercase">{titles[window.id]}</dt>
            <dd className="text-heading font-semibold tabular-nums">{formatUsd(window.total.costUsd)}</dd>
            <dd className="text-caption text-muted tabular-nums">
              {formatCount(window.total.requests)} req · {formatCount(tokensOf(window.total))} tok
              {cached !== undefined && (
                <>
                  {' '}
                  · <span className="font-semibold text-foreground">{formatPercent(cached)}</span> cached
                </>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
