import type { JSX } from 'react';
import clsx from 'clsx';
import type { ProviderTone } from '@/lib/providerTones';
import { cardHead, cardReset, cardValue, MARK, MARK_GAP, MONO_CHAR, type CardLayout, type CardModel } from './laneCard';

/** Text with a halo of the lane's ground, so a line passing behind it never strikes it through. */
const halo = { strokeWidth: 3, paintOrder: 'stroke', strokeLinejoin: 'round' } as const;

/**
 * A window's reset, drawn: an arrow coming round on itself. Its middle is at
 * `y`, its left at `x`; it takes the colour of the text it stands in.
 */
export function ResetMark({ x, y, className }: { x: number; y: number; className?: string }): JSX.Element {
  return (
    <svg
      x={x}
      y={y - MARK / 2}
      width={MARK}
      height={MARK}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

/**
 * Words in a lane with the reset mark between them, `7d ⟳ 12h`, anchored at
 * `x` by their start or end. The words stay whole in the text, spaced, so they
 * read as they are drawn.
 */
export function MarkedText({
  x,
  y,
  anchor,
  before,
  after,
  opacity,
  className,
}: {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  before: string;
  after: string;
  opacity?: number;
  className?: string;
}): JSX.Element {
  const width = (before.length + after.length) * MONO_CHAR + MARK + 2 * MARK_GAP;
  const left = anchor === 'start' ? x : x - width;
  const markLeft = left + before.length * MONO_CHAR + MARK_GAP;
  return (
    <g opacity={opacity} className={className}>
      <text x={left} y={y} {...halo} className="stroke-raised text-micro">
        {`${before} `}
      </text>
      <ResetMark x={markLeft} y={y - 3.5} />
      <text x={markLeft + MARK + MARK_GAP} y={y} {...halo} className="stroke-raised text-micro">
        {` ${after}`}
      </text>
    </g>
  );
}

/**
 * A pinned moment on a lane, as a card: what kind of reading it is (recorded,
 * forecast, or out) and what a forecast rests on; then every window, its name,
 * its share lined up with the others, a bar of it (the main window's forecast
 * band shaded about it), and how long until it resets.
 */
export function LaneCard({
  model,
  layout,
  left,
  top,
  tone,
}: {
  model: CardModel;
  layout: CardLayout;
  left: number;
  top: number;
  tone: ProviderTone;
}): JSX.Element {
  const head = cardHead(model);
  const x = (offset: number): number => left + offset;
  const y = (offset: number): number => top + offset;
  const barX = (share: number): number => Math.max(0, Math.min(1, share)) * layout.barWidth;

  return (
    <>
      <rect
        x={left}
        y={top}
        width={layout.width}
        height={layout.height}
        rx="4"
        strokeWidth="1"
        className="fill-surface stroke-accent"
      />
      <text
        x={x(layout.pad)}
        y={y(layout.headMiddle)}
        dominantBaseline="central"
        className="fill-muted text-micro tabular-nums"
      >
        <tspan
          className={clsx(
            'font-semibold',
            model.kind === 'out' ? 'fill-danger' : model.kind === 'forecast' ? 'fill-accent' : 'fill-foreground'
          )}
        >
          {head.word}
        </tspan>
        {head.note && ` · ${head.note}`}
      </text>
      <line
        x1={x(1)}
        x2={x(layout.width - 1)}
        y1={y(layout.rule)}
        y2={y(layout.rule)}
        strokeWidth="1"
        className="stroke-border"
      />

      {model.rows.map((row, index) => {
        const middle = y(layout.rowMiddles[index] ?? 0);
        const full = row.value !== undefined && row.value >= 1;
        const reset = cardReset(row);
        return (
          <g key={row.tag} data-testid="readout-row" data-main={row.main || undefined}>
            <text x={x(layout.pad)} y={middle} dominantBaseline="central" className="fill-muted text-micro">
              {row.tag}{' '}
            </text>
            <text
              x={x(layout.valueRight)}
              y={middle}
              dominantBaseline="central"
              textAnchor="end"
              className={clsx(
                'text-micro tabular-nums',
                row.value === undefined
                  ? 'fill-muted'
                  : full
                    ? 'fill-danger font-semibold'
                    : 'fill-foreground font-semibold'
              )}
            >
              {cardValue(row)}{' '}
            </text>
            {layout.barLeft !== undefined && (
              <g>
                <rect
                  x={x(layout.barLeft)}
                  y={middle - 2}
                  width={layout.barWidth}
                  height="4"
                  rx="2"
                  className="fill-raised"
                />
                {row.low !== undefined && row.high !== undefined && (
                  <rect
                    x={x(layout.barLeft + barX(row.low))}
                    y={middle - 2}
                    width={Math.max(0, barX(row.high) - barX(row.low))}
                    height="4"
                    opacity="0.35"
                    className={tone.fill}
                  />
                )}
                {row.value !== undefined && row.value > 0 && (
                  <rect
                    x={x(layout.barLeft)}
                    y={middle - 2}
                    width={Math.max(2, barX(row.value))}
                    height="4"
                    rx="2"
                    opacity={row.main ? 1 : 0.7}
                    className={full ? 'fill-danger' : tone.fill}
                  />
                )}
              </g>
            )}
            {reset !== undefined && (
              <g className="text-muted">
                <ResetMark x={x(layout.resetLeft)} y={middle} />
                <text
                  x={x(layout.resetLeft + MARK + MARK_GAP)}
                  y={middle}
                  dominantBaseline="central"
                  className="fill-muted text-micro tabular-nums"
                >
                  {reset}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </>
  );
}
