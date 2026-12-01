import { useRef, useState, type JSX } from 'react';
import { Floating } from '@/components/Data/Floating';
import clsx from 'clsx';
import { formatCount, formatPercent } from '@/lib/format';
import { anthropicInputCostShares, cacheHitRate, contextTokens } from '@/lib/sessions';
import type { SessionCacheProps } from './SessionCache.types';

const KINDS = [
  { key: 'cacheReadTokens', share: 'cacheRead', name: 'Cache read', fill: 'fill-meter', dot: 'bg-meter' },
  { key: 'inputTokens', share: 'input', name: 'Uncached', fill: 'fill-series-3', dot: 'bg-series-3' },
  { key: 'cacheWriteTokens', share: 'cacheWrite', name: 'Cache write', fill: 'fill-warn', dot: 'bg-warn' },
] as const;

type Kind = (typeof KINDS)[number];

/**
 * One line of the breakdown: a bar of the three kinds, each as wide as its
 * share. Pointing at a kind lights it, dims the others, and says what it is
 * beside it.
 */
function Split({
  shares,
  label,
  lit,
  onLight,
  tip,
}: {
  shares: Record<Kind['share'], number>;
  label: string;
  /** The kind pointed at here or in the legend; the others are dimmed. */
  lit: Kind['key'] | undefined;
  onLight: (key: Kind['key'] | undefined) => void;
  /** What to say of a kind pointed at on this bar. */
  tip: (kind: Kind) => JSX.Element;
}): JSX.Element {
  const barRef = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState<Kind['key']>();
  // Where each kind starts: after every kind before it.
  const starts = KINDS.map((_, index) =>
    KINDS.slice(0, index).reduce((sum, kind) => sum + shares[kind.share] * 100, 0)
  );
  const pointedIndex = KINDS.findIndex(kind => kind.key === pointed);
  const pointedKind = KINDS[pointedIndex];
  return (
    <div
      ref={barRef}
      onPointerLeave={() => {
        setPointed(undefined);
        onLight(undefined);
      }}
    >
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
              opacity={lit === undefined || lit === kind.key ? 1 : 0.3}
              className={clsx(kind.fill, 'cursor-default')}
              onPointerEnter={() => {
                setPointed(kind.key);
                onLight(kind.key);
              }}
            />
          );
        })}
      </svg>
      {pointedKind && (
        <Floating
          anchor={barRef}
          across={((starts[pointedIndex] ?? 0) + (shares[pointedKind.share] * 100) / 2) / 100}
          top={() => (barRef.current?.getBoundingClientRect().bottom ?? 0) + 6}
          interactive={false}
          size="tip"
        >
          {tip(pointedKind)}
        </Floating>
      )}
    </div>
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
  // The kind pointed at, on a bar or in the legend: lit on both bars, the rest dimmed.
  const [lit, setLit] = useState<Kind['key']>();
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
  const tip = (kind: Kind): JSX.Element => (
    <div
      aria-hidden="true"
      className="flex flex-col gap-0.5 rounded-md border border-border-strong bg-surface px-3 py-2"
    >
      <span className="flex items-center gap-1.5 text-micro tracking-caps text-muted uppercase">
        <span className={clsx('size-2 rounded-sm', kind.dot)} />
        {kind.name}
      </span>
      <span className="text-title font-semibold tabular-nums">{formatCount(counts[kind.key])}</span>
      <span className="text-micro text-muted tabular-nums">
        {formatPercent(tokenShares[kind.share])} of tokens
        {costShares && ` · ${formatPercent(costShares[kind.share])} of cost`}
      </span>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-display font-semibold tabular-nums">{formatPercent(hit)}</span>
        <span className="text-caption text-muted">of {formatCount(sent)} context tokens read from the cache</span>
      </p>

      <div className="flex flex-col gap-1.5">
        <span className="text-micro tracking-caps text-muted uppercase">Tokens</span>
        <Split
          shares={tokenShares}
          label={`Context tokens: ${formatPercent(hit)} read from the cache`}
          lit={lit}
          onLight={setLit}
          tip={tip}
        />
      </div>

      {costShares && (
        <div className="flex flex-col gap-1.5">
          <span className="text-micro tracking-caps text-muted uppercase">Input cost at Anthropic rates</span>
          <Split
            shares={costShares}
            label={`Input cost: ${formatPercent(costShares.cacheWrite)} on cache writes`}
            lit={lit}
            onLight={setLit}
            tip={tip}
          />
        </div>
      )}

      <dl className="grid grid-cols-3 gap-3">
        {KINDS.map(kind => (
          <div
            key={kind.key}
            onPointerEnter={() => setLit(kind.key)}
            onPointerLeave={() => setLit(undefined)}
            className={clsx('flex flex-col gap-0.5', lit !== undefined && lit !== kind.key && 'opacity-40')}
          >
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
