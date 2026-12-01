import { useEffect, useId, useState, type JSX, type PointerEvent } from 'react';
import clsx from 'clsx';
import type { SessionRequest } from '@/api';
import { Floating } from '@/components/Data/Floating';
import { useElementWidth } from '@/hooks/useElementWidth';
import { formatClock, formatCount, formatDateTime, formatTime, formatUsd } from '@/lib/format';
import { contextTokens, isCacheMiss, requestContinuity } from '@/lib/sessions';
import { niceCeiling } from '@/lib/traffic';
import { RequestTip } from './RequestTip';
import type { SessionChartMetric, SessionChartProps } from './SessionChart.types';

// Laid out in CSS pixels to the width it is given, as the traffic charts are.
const FALLBACK_WIDTH = 720;
const HEIGHT = 300;
const PLOT = { top: 22, bottom: 20 };

/** The smallest bar that still reads as one. */
const MIN_BAR = 1.5;

/** A glow under a solid edge, as every chart here is drawn. */
const GLOW = { top: 0.75, foot: 0.12 };

/** How many times the axis is labelled across the width, at most. */
const TICKS = 6;

/** The parts of a request's context, bottom up: the cache read under the new turn, the write on top. */
const PARTS = [
  { key: 'cacheReadTokens', name: 'Cache read', glow: 'text-meter', line: 'stroke-meter', dot: 'bg-meter' },
  { key: 'inputTokens', name: 'Uncached', glow: 'text-series-3', line: 'stroke-series-3', dot: 'bg-series-3' },
  { key: 'cacheWriteTokens', name: 'Cache write', glow: 'text-warn', line: 'stroke-warn', dot: 'bg-warn' },
] as const;

const SCALE_NOUN: Record<SessionChartMetric, string> = { context: 'tok', cost: '/req', spent: '' };

/** What one request comes to under the metric. */
function valueOf(metric: SessionChartMetric, request: SessionRequest, spent: number): number {
  if (metric === 'context') return contextTokens(request.usage);
  if (metric === 'cost') return request.usage.costUsd;
  return spent;
}

function formatValue(metric: SessionChartMetric, value: number): string {
  return metric === 'context' ? formatCount(value) : formatUsd(value);
}

/**
 * A session's requests one bar each, oldest on the left, so the conversation
 * reads as it grew. By context, each bar is what the request sent, stacked
 * as the cache saw it: read from the cache at the foot, sent uncached, and
 * written to the cache on top in the warning colour. A request that went on
 * from the last writes a sliver; one that missed the cache, or started the
 * conversation over (`▲` above it), writes most of its bar. By cost each
 * bar is what the request cost, a miss in the warning colour; spent, the
 * cost so far as a line, each restart a dot on it. The line above is the
 * readout: the newest request, or the one under the pointer, which a card
 * beside its bar breaks down; a click pins it, until it is clicked again,
 * released, or Escape is pressed.
 */
export function SessionChart({ requests, metric = 'context', label }: SessionChartProps): JSX.Element {
  const [hovered, setHovered] = useState<number>();
  // A click pins a request, by its id, so it holds as more come in.
  const [pinnedId, setPinnedId] = useState<string>();
  const [frame, width] = useElementWidth<HTMLDivElement>(FALLBACK_WIDTH);
  const glowId = useId();
  const pinnedIndex = pinnedId === undefined ? -1 : requests.findIndex(request => request.requestId === pinnedId);
  const pinned = pinnedIndex !== -1;
  useEffect(() => {
    if (!pinned) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPinnedId(undefined);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pinned]);

  if (requests.length === 0) {
    return <p className="flex min-h-40 items-center text-caption text-muted">No request of this session is stored.</p>;
  }

  const spent: number[] = [];
  requests.reduce((total, request) => {
    const next = total + request.usage.costUsd;
    spent.push(next);
    return next;
  }, 0);
  const values = requests.map((request, index) => valueOf(metric, request, spent[index]!));
  const top = niceCeiling(Math.max(0, ...values));

  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  const floor = PLOT.top + plotHeight;
  const step = width / requests.length;
  const gap = step >= 6 ? 2 : step >= 3 ? 1 : 0;
  const barWidth = Math.max(1, step - gap);
  const heightOf = (value: number): number => (value > 0 ? Math.max(MIN_BAR, (value / top) * plotHeight) : 0);
  const xOf = (index: number): number => index * step + gap / 2;
  const glow = (key: string): string => `url(#${glowId}-${key})`;

  const active = pinned ? pinnedIndex : hovered !== undefined && hovered < requests.length ? hovered : undefined;
  const shownIndex = active ?? requests.length - 1;
  const shown = requests[shownIndex]!;
  const continuity = requestContinuity(shown);
  const missed = isCacheMiss(shown);

  const first = Date.parse(requests[0]!.startedAt);
  const last = Date.parse(requests[requests.length - 1]!.startedAt);
  const long = last - first > 20 * 60 * 60_000;
  const tickEvery = Math.max(1, Math.ceil(requests.length / TICKS));

  /** The request under the pointer, or nothing on a plot with no width. */
  const indexAt = (event: { currentTarget: SVGRectElement; clientX: number }): number | undefined => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return undefined;
    const index = Math.floor(((event.clientX - box.left) / box.width) * requests.length);
    return Math.min(requests.length - 1, Math.max(0, index));
  };
  const onPointerMove = (event: PointerEvent<SVGRectElement>): void => {
    const index = indexAt(event);
    if (index !== undefined) setHovered(index);
  };

  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="flex flex-col gap-1.5 text-caption">
        {/* Which request: when, how it went on from the one before, and the model. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span data-testid="reading" className="text-micro tracking-caps text-muted uppercase tabular-nums">
            <span className={clsx(pinned && 'font-semibold text-accent')}>
              {pinned ? 'Pinned' : active === undefined ? 'Latest' : 'At'}
            </span>{' '}
            #{shownIndex + 1} ·{' '}
            {long ? formatDateTime(Date.parse(shown.startedAt)) : formatTime(Date.parse(shown.startedAt))}
          </span>
          <span
            className={clsx(
              'rounded-sm border px-1.5 text-micro',
              continuity.restart || missed ? 'border-warn text-warn' : 'border-border text-muted'
            )}
          >
            {(continuity.restart || missed) && <span aria-hidden="true">▲ </span>}
            {continuity.restart ? 'started over' : missed ? 'cache miss' : continuity.label}
          </span>
          <span className="rounded-sm bg-raised px-1.5 text-micro text-muted">{shown.model}</span>
          {metric === 'context' && (
            <ul aria-label="Colours" className="flex flex-wrap gap-x-3 gap-y-1 text-micro sm:ml-auto">
              {PARTS.map(part => (
                <li key={part.key} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={clsx('size-2 rounded-sm', part.dot)} />
                  <span className="text-muted">{part.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {/* What it came to: the figure drawn first and brightest, then the rest, each named. */}
        <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-micro tracking-caps text-muted uppercase">
              {metric === 'context' ? 'Context' : metric === 'cost' ? 'This request' : 'So far'}
            </dt>
            <dd className="text-title font-semibold">{formatValue(metric, values[shownIndex]!)}</dd>
          </div>
          {[
            { term: 'Read', value: formatCount(shown.usage.cacheReadTokens) },
            { term: 'Uncached', value: formatCount(shown.usage.inputTokens) },
            { term: 'Write', value: formatCount(shown.usage.cacheWriteTokens), warn: missed },
            { term: 'Out', value: formatCount(shown.usage.outputTokens) },
            ...(metric === 'cost' ? [] : [{ term: 'Cost', value: formatUsd(shown.usage.costUsd) }]),
          ].map(entry => (
            <div key={entry.term} className="flex items-baseline gap-1.5">
              <dt className="text-micro tracking-caps text-muted uppercase">{entry.term}</dt>
              <dd className={clsx('font-semibold', entry.warn && 'text-warn')}>{entry.value}</dd>
            </div>
          ))}
        </dl>
      </figcaption>

      <div ref={frame} className="relative">
        <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${HEIGHT}`} className="block h-75 w-full">
          <defs>
            {[
              ...PARTS.map(part => ({ key: part.key, className: part.glow })),
              { key: 'meter', className: 'text-meter' },
            ].map(entry => (
              <linearGradient
                key={entry.key}
                id={`${glowId}-${entry.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
                className={entry.className}
              >
                <stop offset="0" stopColor="currentColor" stopOpacity={GLOW.top} />
                <stop offset="1" stopColor="currentColor" stopOpacity={GLOW.foot} />
              </linearGradient>
            ))}
          </defs>

          {/* The top of the scale, with its figure; the floor the bars stand on. */}
          <line x1="0" x2={width} y1={PLOT.top} y2={PLOT.top} strokeWidth="1" className="stroke-border" />
          <text x="0" y={PLOT.top - 6} className="fill-muted text-micro">
            {formatValue(metric, top)}
            {SCALE_NOUN[metric] && ` ${SCALE_NOUN[metric]}`}
          </text>
          <line x1="0" x2={width} y1={floor} y2={floor} strokeWidth="1" className="stroke-border-strong" />

          {requests.map((request, index) => {
            if (index % tickEvery !== 0 || xOf(index) > width - 56) return null;
            const at = Date.parse(request.startedAt);
            return (
              <g key={`tick-${request.requestId}`}>
                <line
                  x1={xOf(index)}
                  x2={xOf(index)}
                  y1={PLOT.top}
                  y2={floor + 4}
                  strokeWidth="1"
                  className="stroke-border"
                />
                <text x={xOf(index) + 4} y={HEIGHT - 5} className="fill-muted text-micro">
                  {long ? formatDateTime(at) : formatClock(at)}
                </text>
              </g>
            );
          })}

          {active !== undefined && (
            <rect
              data-testid="highlight"
              x={active * step}
              y={PLOT.top}
              width={step}
              height={plotHeight}
              strokeWidth={pinned ? 1 : 0}
              className={clsx('fill-raised', pinned && 'stroke-accent')}
            />
          )}

          {metric === 'context' &&
            requests.map((request, index) => {
              const miss = isCacheMiss(request);
              let base = floor;
              const tops: { y: number; line: string }[] = [];
              return (
                <g key={request.requestId} data-request={index} data-miss={miss || undefined}>
                  {PARTS.map(part => {
                    const tall = heightOf(request.usage[part.key]);
                    if (tall <= 0) return null;
                    base -= tall;
                    tops.push({ y: base, line: part.line });
                    // A miss writes its context again: drawn solid, so it stands out of the glow.
                    const solid = miss && part.key === 'cacheWriteTokens';
                    return (
                      <rect
                        key={part.key}
                        x={xOf(index)}
                        y={base}
                        width={barWidth}
                        height={tall}
                        fill={solid ? undefined : glow(part.key)}
                        className={clsx(solid && 'fill-warn')}
                      />
                    );
                  })}
                  {tops.length > 0 && (
                    <line
                      x1={xOf(index)}
                      x2={xOf(index) + barWidth}
                      y1={tops[tops.length - 1]!.y + 1}
                      y2={tops[tops.length - 1]!.y + 1}
                      strokeWidth="2"
                      className={tops[tops.length - 1]!.line}
                    />
                  )}
                </g>
              );
            })}

          {metric === 'cost' &&
            requests.map((request, index) => {
              const miss = isCacheMiss(request);
              const tall = heightOf(request.usage.costUsd);
              if (tall <= 0) return null;
              return (
                <g key={request.requestId} data-request={index} data-miss={miss || undefined}>
                  <rect
                    x={xOf(index)}
                    y={floor - tall}
                    width={barWidth}
                    height={tall}
                    fill={glow(miss ? 'cacheWriteTokens' : 'meter')}
                  />
                  <line
                    x1={xOf(index)}
                    x2={xOf(index) + barWidth}
                    y1={floor - tall + 1}
                    y2={floor - tall + 1}
                    strokeWidth="2"
                    className={miss ? 'stroke-warn' : 'stroke-meter'}
                  />
                </g>
              );
            })}

          {metric === 'spent' && (
            <g>
              <path
                d={`M ${xOf(0)} ${floor} ${spent
                  .map((value, index) => `L ${xOf(index) + barWidth / 2} ${floor - heightOf(value)}`)
                  .join(' ')} L ${xOf(spent.length - 1) + barWidth} ${floor} Z`}
                fill={glow('meter')}
              />
              <path
                d={spent
                  .map(
                    (value, index) =>
                      `${index === 0 ? 'M' : 'L'} ${xOf(index) + barWidth / 2} ${floor - heightOf(value)}`
                  )
                  .join(' ')}
                fill="none"
                strokeWidth="2"
                strokeLinejoin="round"
                className="stroke-meter"
              />
              {requests.map((request, index) =>
                isCacheMiss(request) ? (
                  <circle
                    key={request.requestId}
                    data-request={index}
                    data-miss
                    cx={xOf(index) + barWidth / 2}
                    cy={floor - heightOf(spent[index]!)}
                    r="3.5"
                    strokeWidth="2"
                    className="fill-surface stroke-warn"
                  />
                ) : null
              )}
            </g>
          )}

          {/* Each restart is marked above the plot, whatever is drawn. */}
          {requests.map((request, index) =>
            request.restart ? (
              <text
                key={`restart-${request.requestId}`}
                data-testid="restart"
                x={xOf(index) + barWidth / 2}
                y={PLOT.top - 6}
                textAnchor="middle"
                className="fill-warn text-micro"
              >
                ▲
              </text>
            ) : null
          )}

          {/* The whole plot is the hover target: the pointer finds a request, never a bar. */}
          <rect
            data-testid="plot"
            x="0"
            y={PLOT.top}
            width={width}
            height={plotHeight}
            fill="none"
            pointerEvents="all"
            className="cursor-pointer"
            onClick={event => {
              const index = indexAt(event);
              const id = index === undefined ? undefined : requests[index]?.requestId;
              setPinnedId(id === undefined || id === pinnedId ? undefined : id);
            }}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHovered(undefined)}
          />
        </svg>
      </div>

      {/* Beside the bar read: following the pointer, or pinned there by a click. */}
      {active !== undefined && (
        <Floating
          anchor={frame}
          across={(active + 1) / requests.length}
          top={() => (frame.current?.getBoundingClientRect().top ?? 0) + PLOT.top}
          interactive={pinned}
        >
          <RequestTip
            request={shown}
            index={shownIndex}
            long={long}
            pinned={pinned}
            onRelease={() => setPinnedId(undefined)}
          />
        </Floating>
      )}
    </figure>
  );
}
