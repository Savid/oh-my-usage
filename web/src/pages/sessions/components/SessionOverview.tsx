import type { JSX } from 'react';
import clsx from 'clsx';
import { formatAge, formatCount, formatDateTime, formatPercent, formatShort, formatUsd } from '@/lib/format';
import { cacheHitRate, sessionLink, sessionSourceName } from '@/lib/sessions';
import type { SessionOverviewProps } from './SessionOverview.types';

/** Below this share read from the cache, a long session is paying to write it again and again. */
const LOW_HIT_RATE = 0.8;

/**
 * Which session this is and what it came to, on the left of the band its page
 * opens on: the client that named it and the id, with a way to open it there;
 * what it cost at API prices as the large figure; then a tile each for how
 * much it did, how long, how large it grew and how well the cache served it,
 * the restarts last and in the warning colour when there were any.
 */
export function SessionOverview({ summary, now }: SessionOverviewProps): JSX.Element {
  const { counts, restarts } = summary;
  const link = sessionLink(summary);
  const hit = cacheHitRate(counts);
  const lowHit = hit !== undefined && hit < LOW_HIT_RATE && counts.requests > 1;
  const span = Date.parse(summary.lastAt) - Date.parse(summary.firstAt);

  const tiles: { term: string; value: string; note?: string; trouble?: boolean }[] = [
    { term: 'Requests', value: formatCount(counts.requests), note: `over ${formatShort(span)}` },
    { term: 'Peak context', value: formatCount(summary.peakContextTokens), note: 'tokens' },
    {
      term: 'Cache hit',
      value: hit === undefined ? '—' : formatPercent(hit),
      note: `${formatCount(counts.cacheReadTokens)} read`,
      trouble: lowHit,
    },
    { term: 'Cache write', value: formatCount(counts.cacheWriteTokens), note: 'tokens' },
    { term: 'Output', value: formatCount(counts.outputTokens), note: 'tokens' },
    { term: 'Restarts', value: String(restarts), note: restarts > 0 ? 'started over' : 'none', trouble: restarts > 0 },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-sm border border-border-strong px-1.5 py-0.5 text-micro tracking-caps uppercase">
            {sessionSourceName(summary.source)}
          </span>
          <span className="text-caption text-muted">
            {summary.app || 'unnamed'}
            {summary.hostname ? ` on ${summary.hostname}` : ''}
          </span>
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="ml-auto flex h-6 items-center gap-1.5 rounded-sm border border-accent px-2 text-micro tracking-caps text-accent uppercase hover:bg-raised"
            >
              Open in {sessionSourceName(summary.source)}
              <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
        <h2 className="font-mono text-title font-semibold break-all">{summary.sessionId}</h2>
        <dl data-testid="facts" className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-caption">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-micro tracking-caps text-muted uppercase">Started</dt>
            <dd className="tabular-nums">{formatDateTime(Date.parse(summary.firstAt))}</dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-micro tracking-caps text-muted uppercase">Last</dt>
            <dd className="tabular-nums">{formatAge(summary.lastAt, now)} ago</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5">
            <dt className="text-micro tracking-caps text-muted uppercase">
              {summary.models.length === 1 ? 'Model' : 'Models'}
            </dt>
            {summary.models.map(model => (
              <dd key={model} className="rounded-sm bg-raised px-1.5 text-micro">
                {model}
              </dd>
            ))}
          </div>
        </dl>
      </div>

      <p className="flex items-baseline gap-2">
        <span className="text-display font-semibold tabular-nums">{formatUsd(counts.costUsd)}</span>
        <span className="text-caption text-muted">at API prices</span>
      </p>

      <dl className="grid grid-cols-3 overflow-hidden rounded-md border border-border">
        {tiles.map((tile, index) => (
          <div
            key={tile.term}
            className={clsx(
              'flex flex-col gap-0.5 px-3 py-2',
              index % 3 !== 0 && 'border-l border-border',
              index >= 3 && 'border-t border-border'
            )}
          >
            <dt className="text-micro tracking-caps text-muted uppercase">{tile.term}</dt>
            <dd className={clsx('text-heading font-semibold tabular-nums', tile.trouble && 'text-warn')}>
              {tile.trouble && <span aria-hidden="true">▲ </span>}
              {tile.value}
            </dd>
            {tile.note && <dd className="text-micro text-muted">{tile.note}</dd>}
          </div>
        ))}
      </dl>

      {restarts > 0 && (
        <p className="text-caption text-warn">
          <span aria-hidden="true">▲ </span>
          Started over {restarts === 1 ? 'once' : `${restarts} times`}. On Anthropic each restart writes the whole
          history to the cache again.
        </p>
      )}
    </div>
  );
}
