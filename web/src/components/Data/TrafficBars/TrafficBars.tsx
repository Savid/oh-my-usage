import { useId, useState, type JSX, type PointerEvent } from 'react';
import clsx from 'clsx';
import { GroupMark } from '@/components/Data/GroupMark';
import { useElementWidth } from '@/hooks/useElementWidth';
import { providerSeries, toneLookup } from '@/lib/breakdown';
import { formatClock, formatCount, formatDateTime, formatDay, formatUsd } from '@/lib/format';
import { amountOf, isShare, metricInfo, sentTokens, type Amounts } from '@/lib/metrics';
import { niceCeiling, stepMs, TOKEN_KINDS, toSteps, type Step } from '@/lib/traffic';
import type { TrafficBarsProps } from './TrafficBars.types';

// The drawing is laid out in CSS pixels to the width it is given, so a bar
// is a whole number of pixels wide and the text stays the size it is set at.
const FALLBACK_WIDTH = 720;
const SIZES = {
  band: { height: 112, className: 'h-28' },
  panel: { height: 208, className: 'h-52' },
};
const PLOT = { top: 14, bottom: 18 };

/** The smallest bar that still reads as one: traffic is never drawn as nothing. */
const MIN_BAR = 1.5;

/**
 * A bar is drawn as the homepage's charts are, a glow under a line: a solid
 * edge in its colour at its top over a body that fades from it towards the
 * floor. The step under the pointer is drawn solid.
 */
const GLOW = { top: 0.7, foot: 0.12 };

/** How many groups the caption names at most: the table under the chart lists them all. */
const CAPTION_NAMES = 4;

/** How close to the right edge a tick label may start before it is left out. */
const LABEL_ROOM = 44;

/**
 * Where the time axis is labelled, by how long a step is: each midnight of a
 * week by hour, every third hour of a day by quarter hour, each quarter of an
 * hour by minute.
 */
function tick(step: Step, stepSeconds: number): string | undefined {
  const date = new Date(step.start);
  if (stepSeconds >= 3600) return date.getHours() === 0 ? formatDay(step.start) : undefined;
  if (stepSeconds >= 900) {
    return date.getMinutes() === 0 && date.getHours() % 3 === 0 ? formatClock(step.start) : undefined;
  }
  return date.getMinutes() % 15 === 0 ? formatClock(step.start) : undefined;
}

/**
 * Traffic over time as bars, one per minute or hour. An amount (the cost at
 * API prices, tokens out or in, requests) is stacked by provider in the
 * provider's colour; the share read from a cache is one bar, from nothing to
 * all of it. The line above the plot is the readout and the legend: it gives
 * the latest full step, or the one under the pointer, in total and for each
 * provider; a chart of its own adds that step's tokens by kind. With `onPin`,
 * a click pins a step: it is read and outlined until it is clicked again.
 */
export function TrafficBars({
  series,
  label,
  size = 'panel',
  measuredSince,
  metric = 'cost',
  groups: given,
  pinnedAt,
  onPin,
}: TrafficBarsProps): JSX.Element {
  const [hovered, setHovered] = useState<number>();
  const [frame, width] = useElementWidth<HTMLDivElement>(FALLBACK_WIDTH);
  const glowId = useId();
  const { height, className } = SIZES[size];
  // Without groups of its own the series is by provider, each in its colour.
  const groups = given ?? providerSeries(series).groups;
  const toneOf = toneLookup(groups);
  const groupOf = (key: string): (typeof groups)[number] | undefined => groups.find(group => group.key === key);

  const steps = toSteps(series);
  const hourly = series.stepSeconds >= 3600;
  // What a bar's height is per: an hour, a quarter hour or a minute.
  const per = hourly ? 'h' : series.stepSeconds >= 900 ? '15 min' : 'min';
  const plotHeight = height - PLOT.top - PLOT.bottom;
  const floor = PLOT.top + plotHeight;
  const stepWidth = width / steps.length;
  const gap = stepWidth >= 6 ? 2 : stepWidth >= 3 ? 1 : 0;
  const info = metricInfo(metric);
  const share = isShare(metric);
  // One glow per colour drawn, each bar fading over its own height.
  const glows = share
    ? [{ key: 'share', className: 'text-meter' }]
    : [...new Set(series.providers.map(entry => entry.provider))].map(provider => ({
        key: provider,
        className: toneOf(provider).icon,
      }));
  const glowOf = (key: string): string => `url(#${glowId}-${key})`;
  // A share is of everything sent in the step; a step that sent nothing has none.
  const shareOf = (amounts: Amounts): number => {
    const sent = sentTokens(amounts);
    return sent > 0 ? amountOf(amounts, metric) / sent : 0;
  };
  const valueOf = (amounts: Amounts): number => (share ? shareOf(amounts) : amountOf(amounts, metric));
  const top = share ? 1 : niceCeiling(Math.max(0, ...steps.map(valueOf)));
  const quiet = steps.every(step => step.parts.length === 0);

  // The last step is still filling, so the readout rests on the one before it.
  const latest = Math.max(0, steps.length - 2);
  // A pinned step holds, whatever the pointer is on, for as long as the chart still shows it.
  const pinnedIndex = pinnedAt === undefined ? -1 : steps.findIndex(step => step.start === pinnedAt);
  const pinned = pinnedIndex !== -1;
  const active = pinned ? pinnedIndex : hovered !== undefined && hovered < steps.length ? hovered : undefined;
  const shown = steps[active ?? latest]!;

  // The caption names a few: every group when there are few, else the busiest in the step read.
  const named =
    series.providers.length <= CAPTION_NAMES
      ? series.providers
      : series.providers
          .map(entry => ({ entry, part: shown.parts.find(candidate => candidate.provider === entry.provider) }))
          .filter(({ part }) => part !== undefined && valueOf(part) > 0)
          .sort((one, other) => valueOf(other.part!) - valueOf(one.part!))
          .slice(0, CAPTION_NAMES)
          .map(({ entry }) => entry);

  const measuredFrom = measuredSince === undefined ? undefined : Date.parse(measuredSince);
  const estimated = (step: Step): boolean => measuredFrom !== undefined && step.start + stepMs(series) <= measuredFrom;
  const boundary =
    measuredFrom === undefined ? undefined : ((measuredFrom - Date.parse(series.start)) / stepMs(series)) * stepWidth;
  const marked = boundary !== undefined && boundary > 0 && boundary < width;

  /** The step under the pointer, or nothing on a plot with no width. */
  const stepAt = (event: { currentTarget: SVGRectElement; clientX: number }): number | undefined => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return undefined;
    const index = Math.floor(((event.clientX - box.left) / box.width) * steps.length);
    return Math.min(steps.length - 1, Math.max(0, index));
  };
  const onPointerMove = (event: PointerEvent<SVGRectElement>): void => {
    const index = stepAt(event);
    if (index !== undefined) setHovered(index);
  };

  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-caption">
        <span className="text-micro tracking-caps text-muted uppercase">
          {pinned ? 'Pinned' : active === undefined ? 'Latest' : 'At'}{' '}
          {hourly ? formatDateTime(shown.start) : formatClock(shown.start)}
        </span>
        <span className="tabular-nums">
          <span className="font-semibold">{info.format(valueOf(shown))}</span>{' '}
          <span className="text-muted">{info.noun}</span>
        </span>
        {/* The rest of the step, without saying the figure twice. */}
        <span className="text-muted tabular-nums">
          {metric !== 'cost' && `${formatUsd(shown.costUsd)} · `}
          {formatCount(shown.requests)} req · {formatCount(shown.tokens)} tok
        </span>
        {estimated(shown) && <span className="text-muted">estimate</span>}

        {named.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 sm:ml-auto">
            {named.map(entry => {
              const part = shown.parts.find(candidate => candidate.provider === entry.provider);
              return (
                <li key={entry.provider} className="flex items-center gap-1.5">
                  {groupOf(entry.provider) && <GroupMark group={groupOf(entry.provider)!} />}
                  <span className="text-muted">{groupOf(entry.provider)?.name ?? entry.provider}</span>
                  <span className="font-semibold tabular-nums">{part ? info.format(valueOf(part)) : '—'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </figcaption>

      {/* A chart of its own has room to say what kinds of token those were. */}
      {size === 'panel' && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
          {TOKEN_KINDS.map(kind => (
            <div key={kind.key} className="flex items-baseline gap-1.5">
              <dt className="text-micro tracking-caps text-muted uppercase">{kind.name}</dt>
              <dd className="font-semibold tabular-nums">{formatCount(shown[kind.key])}</dd>
            </div>
          ))}
        </dl>
      )}

      <div ref={frame} className="relative">
        <svg
          role="img"
          aria-label={label}
          viewBox={`0 0 ${width} ${height}`}
          className={clsx('block w-full', className)}
        >
          <defs>
            {glows.map(glow => (
              <linearGradient
                key={glow.key}
                id={`${glowId}-${glow.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
                className={glow.className}
              >
                <stop offset="0" stopColor="currentColor" stopOpacity={GLOW.top} />
                <stop offset="1" stopColor="currentColor" stopOpacity={GLOW.foot} />
              </linearGradient>
            ))}
          </defs>
          {/* The top of the scale, with its figure; the floor the bars stand on. */}
          <line x1="0" x2={width} y1={PLOT.top} y2={PLOT.top} strokeWidth="1" className="stroke-border" />
          <text x="0" y={PLOT.top - 4} className="fill-muted text-micro">
            {share ? info.format(top) : `${info.format(top)}/${per}`}
          </text>
          <line x1="0" x2={width} y1={floor} y2={floor} strokeWidth="1" className="stroke-border-strong" />

          {steps.map((step, index) => {
            const text = tick(step, series.stepSeconds);
            const x = index * stepWidth;
            if (text === undefined || x > width - LABEL_ROOM) return null;

            return (
              <g key={step.start}>
                <line x1={x} x2={x} y1={PLOT.top} y2={floor + 4} strokeWidth="1" className="stroke-border" />
                <text x={x + 4} y={height - 4} className="fill-muted text-micro">
                  {text}
                </text>
              </g>
            );
          })}

          {active !== undefined && (
            <rect
              data-testid="highlight"
              x={active * stepWidth}
              y={PLOT.top}
              width={stepWidth}
              height={plotHeight}
              strokeWidth={pinned ? 1 : 0}
              className={clsx('fill-raised', pinned && 'stroke-accent')}
            />
          )}

          {steps.map((step, index) => {
            let base = floor;

            // A share does not stack: one bar for all providers, in the app's own data colour.
            if (share) {
              const tall = step.parts.length > 0 ? Math.max(MIN_BAR, shareOf(step) * plotHeight) : 0;
              return (
                <g key={step.start} data-step={index}>
                  {tall > 0 && (
                    <>
                      <rect
                        x={index * stepWidth + gap / 2}
                        y={floor - tall}
                        width={Math.max(1, stepWidth - gap)}
                        height={tall}
                        fill={glowOf('share')}
                        className={clsx(index === active && 'fill-meter')}
                      />
                      <line
                        x1={index * stepWidth + gap / 2}
                        x2={index * stepWidth + gap / 2 + Math.max(1, stepWidth - gap)}
                        y1={floor - tall + 1}
                        y2={floor - tall + 1}
                        strokeWidth="2"
                        className="stroke-meter"
                      />
                    </>
                  )}
                </g>
              );
            }

            return (
              <g key={step.start} data-step={index}>
                {step.parts.map(part => {
                  const value = amountOf(part, metric);
                  if (value <= 0) return null;
                  const tall = Math.max(MIN_BAR, (value / top) * plotHeight);
                  base -= tall;

                  const tone = toneOf(part.provider);
                  return (
                    <g key={part.provider}>
                      <rect
                        x={index * stepWidth + gap / 2}
                        y={base}
                        width={Math.max(1, stepWidth - gap)}
                        // A sliver of the surface between two providers' parts.
                        height={tall > 3 ? tall - 1 : tall}
                        fill={glowOf(part.provider)}
                        className={clsx(index === active && tone.fill)}
                      />
                      <line
                        x1={index * stepWidth + gap / 2}
                        x2={index * stepWidth + gap / 2 + Math.max(1, stepWidth - gap)}
                        y1={base + 1}
                        y2={base + 1}
                        strokeWidth="2"
                        className={tone.line}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {marked && (
            <g data-testid="measured-from">
              <line
                x1={boundary}
                x2={boundary}
                y1={PLOT.top}
                y2={floor}
                strokeWidth="1"
                strokeDasharray="2 3"
                className="stroke-border-strong"
              />
              <text
                x={boundary > width - 96 ? boundary - 6 : boundary + 6}
                y={PLOT.top + 12}
                textAnchor={boundary > width - 96 ? 'end' : 'start'}
                className="fill-muted text-micro"
              >
                {boundary > width - 96 ? 'estimated before' : 'measured from here'}
              </text>
            </g>
          )}

          {/* The whole plot is the hover target: the pointer finds a step, never a bar. */}
          <rect
            data-testid="plot"
            x="0"
            y={PLOT.top}
            width={width}
            height={plotHeight}
            fill="none"
            pointerEvents="all"
            className={clsx(onPin && 'cursor-pointer')}
            onClick={
              onPin &&
              (event => {
                const index = stepAt(event);
                const start = index === undefined ? undefined : steps[index]?.start;
                onPin(start === undefined || start === pinnedAt ? undefined : start);
              })
            }
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHovered(undefined)}
          />
        </svg>

        {quiet && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-caption text-muted">
            No traffic in this period.
          </p>
        )}
      </div>
    </figure>
  );
}
