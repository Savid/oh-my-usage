import type { JSX } from 'react';
import clsx from 'clsx';
import { formatCount, formatPercent } from '@/lib/format';
import { anthropicInputCostShares, cacheHitRate, contextTokens } from '@/lib/sessions';
import type { SessionCacheProps } from './SessionCache.types';

const KINDS = [
  { key: 'cacheReadTokens', share: 'cacheRead', name: 'Cache read', fill: 'fill-meter', dot: 'bg-meter' },
  { key: 'inputTokens', share: 'input', name: 'Uncached', fill: 'fill-series-3', dot: 'bg-series-3' },
  { key: 'cacheWriteTokens', share: 'cacheWrite', name: 'Cache write', fill: 'fill-warn', dot: 'bg-warn' },
] as const;

/** One line of the breakdown: a bar of the three kinds, each as wide as its share. */
function Split({
  shares,
  label,
}: {
  shares: Record<(typeof KINDS)[number]['share'], number>;
  label: string;
}): JSX.Element {
  // Where each kind starts: after every kind before it.
  const starts = KINDS.map((_, index) =>
    KINDS.slice(0, index).reduce((sum, kind) => sum + shares[kind.share] * 100, 0)
  );
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 1" preserveAspectRatio="none" className="block h-3 w-full">
      <rect width="100" height="1" className="fill-raised" />
      {KINDS.map((kind, index) => {
        const width = shares[kind.share] * 100;
        if (width <= 0) return null;
        // A sliver of the surface between two kinds, unless one is a sliver itself.
        return (
          <rect
            key={kind.key}
            x={starts[index]}
            width={width > 1 ? width - 0.3 : Math.max(0.4, width)}
            height="1"
            className={kind.fill}
          />
        );
      })}
    </svg>
  );
}

/**
 * Where the session's context went: the share read from the cache as the
 * figure, then a bar of every context token it sent by kind. Anthropic bills
 * a cache write at 1.25 times uncached input and a read at a tenth, so on
 * Anthropic a second bar splits the input cost the same way: writes a few
 * percent of the tokens can be most of what the context cost.
 */
export function SessionCache({ counts, anthropic }: SessionCacheProps): JSX.Element {
  const sent = contextTokens(counts);
  const hit = cacheHitRate(counts);

  if (sent === 0 || hit === undefined) {
    return <p className="text-caption text-muted">The session sent no context.</p>;
  }

  const tokenShares = {
    cacheRead: counts.cacheReadTokens / sent,
    input: counts.inputTokens / sent,
    cacheWrite: counts.cacheWriteTokens / sent,
  };
  const costShares = anthropic ? anthropicInputCostShares(counts) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-display font-semibold tabular-nums">{formatPercent(hit)}</span>
        <span className="text-caption text-muted">of {formatCount(sent)} context tokens read from the cache</span>
      </p>

      <div className="flex flex-col gap-1.5">
        <span className="text-micro tracking-caps text-muted uppercase">Tokens</span>
        <Split shares={tokenShares} label={`Context tokens: ${formatPercent(hit)} read from the cache`} />
      </div>

      {costShares && (
        <div className="flex flex-col gap-1.5">
          <span className="text-micro tracking-caps text-muted uppercase">Input cost at Anthropic rates</span>
          <Split shares={costShares} label={`Input cost: ${formatPercent(costShares.cacheWrite)} on cache writes`} />
        </div>
      )}

      <dl className="grid grid-cols-3 gap-3">
        {KINDS.map(kind => (
          <div key={kind.key} className="flex flex-col gap-0.5">
            <dt className="flex items-center gap-1.5 text-micro tracking-caps text-muted uppercase">
              <span aria-hidden="true" className={clsx('size-2 rounded-sm', kind.dot)} />
              {kind.name}
            </dt>
            <dd className="text-title font-semibold tabular-nums">{formatCount(counts[kind.key])}</dd>
            <dd className="text-micro text-muted tabular-nums">
              {formatPercent(tokenShares[kind.share])} of tokens
              {costShares && ` · ${formatPercent(costShares[kind.share])} of cost`}
            </dd>
          </div>
        ))}
      </dl>

      {costShares && costShares.cacheWrite > tokenShares.cacheWrite * 2 && (
        <p className="text-caption text-muted">
          Cache writes are{' '}
          <span className="font-semibold text-foreground">{formatPercent(tokenShares.cacheWrite)}</span> of the context
          and <span className="font-semibold text-warn">{formatPercent(costShares.cacheWrite)}</span> of what it cost to
          send.
        </p>
      )}
    </div>
  );
}
