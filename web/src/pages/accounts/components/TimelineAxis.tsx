import type { JSX } from 'react';
import clsx from 'clsx';
import { formatClock, formatDateTime, formatDay } from '@/lib/format';
import { midnights } from '@/lib/timeline';
import { useElementSize } from '@/pages/accounts/hooks/useElementSize';
import type { TimelineAxisProps } from './TimelineAxis.types';

const HEIGHT = 36;

/** A character of the small type, wide enough to size a pill around its words. */
const CHAR = 7;

/** The least room between two days' names; with less, only every second or third day is named. */
const DAY_SPACING = 56;

/** A day's name needs this much room clear of now's pill, or it is left off. */
const PILL_ROOM = 44;

/** A pill of words at `x`, kept inside the axis. */
function Pill({
  x,
  width,
  label,
  className,
  textClassName,
  testId,
}: {
  x: number;
  width: number;
  label: string;
  className: string;
  textClassName: string;
  testId?: string;
}): JSX.Element {
  const size = label.length * CHAR + 14;
  const left = Math.min(Math.max(x - size / 2, 0), width - size);
  return (
    <g data-testid={testId}>
      <rect x={left} y={2} width={size} height={16} rx={3} className={className} />
      <text
        x={left + size / 2}
        y={10}
        textAnchor="middle"
        dominantBaseline="central"
        className={clsx('text-micro font-semibold tracking-caps', textClassName)}
      >
        {label}
      </text>
    </g>
  );
}

/**
 * The time axis every lane shares, over the lanes: each day named after its
 * midnight, a bold pill at now with what is recorded to its left and what
 * is forecast to its right, and a pill at the moment the pointer reads.
 */
export function TimelineAxis({ span, now, cursor }: TimelineAxisProps): JSX.Element {
  const [box, { width }] = useElementSize<HTMLDivElement>({ width: 960, height: HEIGHT });
  const length = Math.max(1, span.end - span.start);
  const x = (time: number): number => ((time - span.start) / length) * width;
  const nowX = x(now);
  const days = midnights(span.start, span.end);
  const dayWidth = (width * 86_400_000) / length;
  const every = Math.max(1, Math.ceil(DAY_SPACING / dayWidth));
  const pointed = cursor !== undefined && cursor >= span.start && cursor <= span.end ? cursor : undefined;

  return (
    <div ref={box} className="relative h-9 w-full">
      <svg
        role="img"
        aria-label={`From ${formatDateTime(span.start)}, recorded, to now, then forecast to ${formatDateTime(span.end)}`}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="absolute inset-0 block size-full overflow-visible"
      >
        <rect x={nowX} y={0} width={Math.max(0, width - nowX)} height={HEIGHT} className="fill-raised" />
        {days.map((day, index) => (
          <g key={day}>
            <line
              x1={x(day)}
              x2={x(day)}
              y1={20}
              y2={HEIGHT}
              strokeWidth="1"
              strokeDasharray="2 4"
              className="stroke-border"
            />
            {index % every === every - 1 && Math.abs(x(day) + 22 - nowX) > PILL_ROOM && x(day) < width - 44 && (
              <text x={x(day) + 4} y={30} className="fill-muted text-micro">
                {formatDay(day)}
              </text>
            )}
          </g>
        ))}
        {nowX > 120 && (
          <text x={nowX - 46} y={10} textAnchor="end" dominantBaseline="central" className="fill-muted text-micro">
            ◂ RECORDED
          </text>
        )}
        {width - nowX > 120 && (
          <text x={nowX + 46} y={10} dominantBaseline="central" className="fill-muted text-micro">
            FORECAST ▸
          </text>
        )}
        <line x1={nowX} x2={nowX} y1={16} y2={HEIGHT} strokeWidth="2" className="stroke-foreground" />
        <Pill
          x={nowX}
          width={width}
          label={`NOW ${formatClock(now)}`}
          className="fill-foreground"
          textClassName="fill-surface"
        />
        {pointed !== undefined && (
          <>
            <line
              x1={x(pointed)}
              x2={x(pointed)}
              y1={16}
              y2={HEIGHT}
              strokeWidth="1"
              className="stroke-border-strong"
            />
            <Pill
              testId="axis-cursor"
              x={x(pointed)}
              width={width}
              label={formatDateTime(pointed)}
              className="fill-accent"
              textClassName="fill-accent-foreground"
            />
          </>
        )}
      </svg>
    </div>
  );
}
