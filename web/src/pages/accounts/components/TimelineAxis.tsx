import type { JSX } from 'react';
import clsx from 'clsx';
import { formatClock, formatDateTime, formatDay } from '@/lib/format';
import { midnights } from '@/lib/timeline';
import { useElementSize } from '@/pages/accounts/hooks/useElementSize';
import type { TimelineAxisProps } from './TimelineAxis.types';

const HEIGHT = 20;

/** A character of the small type, generously, to size words and the pills around them. */
const CHAR = 7;

/** A pill's padding either side of its words, and the room kept between words. */
const PILL_PAD = 6;
const GAP = 6;

/** The least room between two days' names; with less, only every second or third day is named. */
const DAY_SPACING = 56;

/** One line: the pills, the captions and the days' names share it, kept apart. */
const PILL_TOP = 2;
const PILL_HEIGHT = 16;
const MIDDLE = PILL_TOP + PILL_HEIGHT / 2;

/** How far a day's name sits right of its midnight's tick. */
const DAY_INSET = 4;

/** A stretch of the axis, left to right. */
interface Span {
  left: number;
  right: number;
}

function apart(a: Span, b: Span): boolean {
  return a.right + GAP <= b.left || b.right + GAP <= a.left;
}

/** A pill of words centred on `x`, kept inside the axis. */
function pillAt(x: number, label: string, width: number): Span {
  const size = label.length * CHAR + 2 * PILL_PAD;
  const left = Math.min(Math.max(x - size / 2, 0), Math.max(0, width - size));
  return { left, right: left + size };
}

/**
 * A pill moved off another it would land on: to the side it is on, or the
 * other when that side has no room; where it is when neither has.
 */
function beside(pill: Span, other: Span, width: number): Span {
  if (apart(pill, other)) return pill;
  const size = pill.right - pill.left;
  const right: Span = { left: other.right + GAP, right: other.right + GAP + size };
  const left: Span = { left: other.left - GAP - size, right: other.left - GAP };
  const fits = (at: Span): boolean => at.left >= 0 && at.right <= width;
  const towards = pill.left + size / 2 >= (other.left + other.right) / 2 ? [right, left] : [left, right];
  return towards.find(fits) ?? pill;
}

function Pill({
  at,
  label,
  className,
  textClassName,
  testId,
}: {
  at: Span;
  label: string;
  className: string;
  textClassName: string;
  testId?: string;
}): JSX.Element {
  return (
    <g data-testid={testId}>
      <rect x={at.left} y={PILL_TOP} width={at.right - at.left} height={PILL_HEIGHT} rx={3} className={className} />
      <text
        x={(at.left + at.right) / 2}
        y={MIDDLE}
        textAnchor="middle"
        dominantBaseline="central"
        className={clsx('text-micro font-semibold', textClassName)}
      >
        {label}
      </text>
    </g>
  );
}

/**
 * The time axis every lane shares, on one line over the lanes: a bold pill
 * at now with what is recorded to its left and what is forecast to its
 * right, a pill at the moment the pointer reads, and each day named after
 * its midnight. Everything keeps inside the axis and clear of the rest: the
 * pills come first, then the captions, then the days' names, and a word with
 * no room is left off rather than cut.
 */
export function TimelineAxis({ span, now, cursor, pinned = false }: TimelineAxisProps): JSX.Element {
  const [box, { width }] = useElementSize<HTMLDivElement>({ width: 960, height: HEIGHT });
  const length = Math.max(1, span.end - span.start);
  const x = (time: number): number => ((time - span.start) / length) * width;
  const nowX = x(now);
  const nowLabel = `NOW ${formatClock(now)}`;
  const nowPill = pillAt(nowX, nowLabel, width);
  const pointed = cursor !== undefined && cursor >= span.start && cursor <= span.end ? cursor : undefined;
  const pointedLabel = pointed === undefined ? '' : `${pinned ? 'PINNED ' : ''}${formatDateTime(pointed)}`;
  const pointedPill =
    pointed === undefined ? undefined : beside(pillAt(x(pointed), pointedLabel, width), nowPill, width);

  /** Inside the axis and clear of both pills. */
  const clear = (at: Span): boolean =>
    at.left >= 0 && at.right <= width && apart(at, nowPill) && (pointedPill === undefined || apart(at, pointedPill));

  const recorded = '◂ RECORDED';
  const recordedAt: Span = { left: nowPill.left - GAP - recorded.length * CHAR, right: nowPill.left - GAP };
  const forecast = 'FORECAST ▸';
  const forecastAt: Span = { left: nowPill.right + GAP, right: nowPill.right + GAP + forecast.length * CHAR };
  const recordedShown = clear(recordedAt);
  const forecastShown = clear(forecastAt);
  const captions = [...(recordedShown ? [recordedAt] : []), ...(forecastShown ? [forecastAt] : [])];

  const days = midnights(span.start, span.end);
  const dayWidth = (width * 86_400_000) / length;
  const every = Math.max(1, Math.ceil(DAY_SPACING / dayWidth));
  const dayAt = (day: number): Span => ({
    left: x(day) + DAY_INSET,
    right: x(day) + DAY_INSET + formatDay(day).length * CHAR,
  });
  const named = new Set(
    days.filter(
      (day, index) =>
        index % every === every - 1 && clear(dayAt(day)) && captions.every(caption => apart(dayAt(day), caption))
    )
  );

  return (
    <div ref={box} className="relative h-5 w-full">
      <svg
        role="img"
        aria-label={`From ${formatDateTime(span.start)}, recorded, to now, then forecast to ${formatDateTime(span.end)}`}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="absolute inset-0 block size-full"
      >
        <rect x={nowX} y={0} width={Math.max(0, width - nowX)} height={HEIGHT} className="fill-raised" />
        {days.map(day => (
          <g key={day}>
            <line
              x1={x(day)}
              x2={x(day)}
              y1={0}
              y2={HEIGHT}
              strokeWidth="1"
              strokeDasharray="2 4"
              className="stroke-border"
            />
            {named.has(day) && (
              <text x={dayAt(day).left} y={MIDDLE} dominantBaseline="central" className="fill-muted text-micro">
                {formatDay(day)}
              </text>
            )}
          </g>
        ))}
        {recordedShown && (
          <text
            x={recordedAt.right}
            y={MIDDLE}
            textAnchor="end"
            dominantBaseline="central"
            className="fill-muted text-micro"
          >
            {recorded}
          </text>
        )}
        {forecastShown && (
          <text x={forecastAt.left} y={MIDDLE} dominantBaseline="central" className="fill-muted text-micro">
            {forecast}
          </text>
        )}
        <line x1={nowX} x2={nowX} y1={0} y2={HEIGHT} strokeWidth="2" className="stroke-foreground" />
        <Pill at={nowPill} label={nowLabel} className="fill-foreground" textClassName="fill-surface" />
        {pointed !== undefined && pointedPill && (
          <>
            <line
              x1={x(pointed)}
              x2={x(pointed)}
              y1={0}
              y2={HEIGHT}
              strokeWidth={pinned ? 1.5 : 1}
              className={pinned ? 'stroke-accent' : 'stroke-border-strong'}
            />
            <Pill
              testId="axis-cursor"
              at={pointedPill}
              label={pointedLabel}
              className="fill-accent"
              textClassName="fill-accent-foreground"
            />
          </>
        )}
      </svg>
    </div>
  );
}
