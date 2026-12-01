import type { JSX, ReactNode } from 'react';
import clsx from 'clsx';
import type { SessionRequest } from '@/api';
import { formatCount, formatDateTime, formatTime, formatUsd } from '@/lib/format';
import { contextTokens, isCacheMiss, requestContinuity } from '@/lib/sessions';

/** The parts of a request's context, as the chart stacks them, each with its colour. */
const PARTS = [
  { key: 'cacheReadTokens', name: 'Cache read', dot: 'bg-meter' },
  { key: 'inputTokens', name: 'Uncached', dot: 'bg-series-3' },
  { key: 'cacheWriteTokens', name: 'Cache write', dot: 'bg-warn' },
] as const;

/** A line of the card: what it is, and its figure at the end. */
function Line({ name, children }: { name: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="shrink-0 text-muted">{name}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/**
 * One request of a session's chart, beside its bar: which it was and when,
 * how it went on from the one before, the model, its context part by part in
 * the chart's colours, what it wrote out, and what it cost. Pinned, it can be
 * released; following the pointer, it only shows.
 */
export function RequestTip({
  request,
  index,
  long,
  pinned,
  onRelease,
}: {
  request: SessionRequest;
  /** Its place in the session, from 0. */
  index: number;
  /** Whether the session runs over days, so the time needs its date. */
  long: boolean;
  pinned: boolean;
  onRelease: () => void;
}): JSX.Element {
  const continuity = requestContinuity(request);
  const missed = isCacheMiss(request);
  const started = Date.parse(request.startedAt);
  const context = contextTokens(request.usage);
  const title = `#${index + 1} · ${long ? formatDateTime(started) : formatTime(started)}`;

  return (
    <section
      aria-label={pinned ? `Pinned at request ${title}` : undefined}
      aria-hidden={pinned ? undefined : true}
      className={clsx(
        'flex flex-col rounded-md border bg-surface text-caption',
        pinned ? 'pointer-events-auto border-accent' : 'border-border-strong'
      )}
    >
      <header className="flex items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-3">
        <h3 className="min-w-0 truncate text-micro font-semibold tabular-nums">{title}</h3>
        <span className={clsx('text-micro', continuity.restart || missed ? 'text-warn' : 'text-muted')}>
          {(continuity.restart || missed) && <span aria-hidden="true">▲ </span>}
          {missed && !continuity.restart ? 'cache miss' : continuity.label}
        </span>
        {pinned ? (
          <button
            type="button"
            aria-label="Release"
            onClick={onRelease}
            className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-raised hover:text-foreground"
          >
            <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5">
              <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        ) : (
          <span className="ml-auto flex h-6 items-center text-micro text-muted">click to pin</span>
        )}
      </header>
      <dl className="flex flex-col gap-0.5 px-3 py-2 tabular-nums">
        <Line name="Model">
          <span className="truncate">{request.model}</span>
        </Line>
        <Line name="Context">
          <span className="font-semibold">{formatCount(context)}</span>
        </Line>
        {PARTS.map(part => (
          <Line
            key={part.key}
            name={
              <span className="flex items-center gap-1.5 pl-2">
                <span aria-hidden="true" className={clsx('size-2 rounded-full', part.dot)} />
                {part.name}
              </span>
            }
          >
            <span className={part.key === 'cacheWriteTokens' && missed ? 'font-semibold text-warn' : 'text-muted'}>
              {formatCount(request.usage[part.key])}
            </span>
          </Line>
        ))}
        <Line name="Output">{formatCount(request.usage.outputTokens)}</Line>
        <Line name="API value">
          <span className="font-semibold">{formatUsd(request.usage.costUsd)}</span>
        </Line>
      </dl>
    </section>
  );
}
