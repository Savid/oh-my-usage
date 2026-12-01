import type { JSX } from 'react';
import clsx from 'clsx';
import { formatClock, formatDateTime, formatDay } from '@/lib/format';
import { midnights } from '@/lib/timeline';
import { useElementSize } from '@/pages/accounts/hooks/useElementSize';
import type { TimelineAxisProps } from './TimelineAxis.types';

const HEIGHT = 36;

/** A character of the small type, generously, to size words and the pills around them. */
const CHAR = 7;

/** A pill's padding either side of its words, and the room kept between words. */
const PILL_PAD = 6;
const GAP = 6;

/** The least room between two days' names; with less, only every second or third day is named. */
const DAY_SPACING = 56;

/** The top line holds the pills and the captions; the day names sit on the line under. */
const PILL_TOP = 2;
const PILL_HEIGHT = 16;
const DAY_BASELINE = 30;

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
        y={PILL_TOP + PILL_HEIGHT / 2}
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
 * The time axis every lane shares, over the lanes: each day named after its
 * midnight, a bold pill at now with what is recorded to its left and what
 * is forecast to its right, and a pill at the moment the pointer reads.
 * Everything keeps inside the axis: a caption or a day's name with no room
 * is left off rather than cut, and the pointer's pill hides the captions it
 * would cover.
 */
export function TimelineAxis({ span, now, cursor }: TimelineAxisProps): JSX.Element {
  const [box, { width }] = useElementSize<HTMLDivElement>({ width: 960, height: HEIGHT });
  const length = Math.max(1, span.end - span.start);
  const x = (time: number): number => ((time - span.start) / length) * width;
  const nowX = x(now);
  const nowLabel = `NOW ${formatClock(now)}`;
  const nowPill = pillAt(nowX, nowLabel, width);
  const pointed = cursor !== undefined && cursor >= span.start && cursor <= span.end ? cursor : undefined;
  const pointedLabel = pointed === undefined ? '' : formatDateTime(pointed);
  const pointedPill =
    pointed === undefined ? undefined : beside(pillAt(x(pointed), pointedLabel, width), nowPill, width);

  const recorded = '◂ RECORDED';
  const recordedAt: Span = { left: nowPill.left - GAP - recorded.length * CHAR, right: nowPill.left - GAP };
  const forecast = 'FORECAST ▸';
  const forecastAt: Span = { left: nowPill.right + GAP, right: nowPill.right + GAP + forecast.length * CHAR };
  const captionShown = (at: Span): boolean =>
    at.left >= 0 && at.right <= width && (pointedPill === undefined || apart(at, pointedPill));

  const days = midnights(span.start, span.end);
  const dayWidth = (width * 86_400_000) / length;
  const every = Math.max(1, Math.ceil(DAY_SPACING / dayWidth));
  // Now's line runs down through the day names; a name keeps clear of it.
  const nowLine: Span = { left: nowX - 1, right: nowX + 1 };

  return (
    <div ref={box} className="relative h-9 w-full">
      <svg
        role="img"
        aria-label={`From ${formatDateTime(span.start)}, recorded, to now, then forecast to ${formatDateTime(span.end)}`}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="absolute inset-0 block size-full"
      >
        <rect x={nowX} y={0} width={Math.max(0, width - nowX)} height={HEIGHT} className="fill-raised" />
        {days.map((day, index) => {
          const name = formatDay(day);
          const at: Span = { left: x(day) + 4, right: x(day) + 4 + name.length * CHAR };
          const named = index % every === every - 1 && at.right <= width && apart(at, nowLine);
          return (
            <g key={day}>
              <line
                x1={x(day)}
                x2={x(day)}
                y1={PILL_TOP + PILL_HEIGHT + 2}
                y2={HEIGHT}
                strokeWidth="1"
                strokeDasharray="2 4"
                className="stroke-border"
              />
              {named && (
                <text x={at.left} y={DAY_BASELINE} className="fill-muted text-micro">
                  {name}
                </text>
              )}
            </g>
          );
        })}
        {captionShown(recordedAt) && (
          <text
            x={recordedAt.right}
            y={PILL_TOP + PILL_HEIGHT / 2}
            textAnchor="end"
            dominantBaseline="central"
            className="fill-muted text-micro"
          >
            {recorded}
          </text>
        )}
        {captionShown(forecastAt) && (
          <text
            x={forecastAt.left}
            y={PILL_TOP + PILL_HEIGHT / 2}
            dominantBaseline="central"
            className="fill-muted text-micro"
          >
            {forecast}
          </text>
        )}
        <line
          x1={nowX}
          x2={nowX}
          y1={PILL_TOP + PILL_HEIGHT}
          y2={HEIGHT}
          strokeWidth="2"
          className="stroke-foreground"
        />
        <Pill at={nowPill} label={nowLabel} className="fill-foreground" textClassName="fill-surface" />
        {pointed !== undefined && pointedPill && (
          <>
            <line
              x1={x(pointed)}
              x2={x(pointed)}
              y1={PILL_TOP + PILL_HEIGHT}
              y2={HEIGHT}
              strokeWidth="1"
              className="stroke-border-strong"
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
