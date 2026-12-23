import { useId, type JSX, type PointerEvent } from 'react';
import clsx from 'clsx';
import type { Limit, LimitForecast, TrafficSeries, UsageTrend } from '@/api';
import {
  limitBlockedUntil,
  limitSeverity,
  limitTag,
  primaryLimit,
  providerName,
  resetKind,
  resetOutlook,
  shortLimitLabel,
} from '@/lib/accounts';
import { viewAccount } from '@/lib/fleet';
import { formatCount, formatPercent, formatShort } from '@/lib/format';
import { planMark, planOnTrack, priorityMark, refillsFirst } from '@/lib/resetPlan';
import { providerTone, type ProviderTone } from '@/lib/providerTones';
import { ahead, basisWords, type Ahead } from '@/lib/pathAhead';
import type { SparkPoint } from '@/lib/sparkline';
import { clipPath, midnights, valueAlong, type Span } from '@/lib/timeline';
import { useElementSize } from '@/pages/accounts/hooks/useElementSize';
import { LaneCard, MarkedText } from './LaneCard';
import { cardLayout, type CardModel } from './laneCard';
import type { UsageLaneProps } from './UsageLane.types';

/** Room above the plot for the words that mark a moment: a reset, a run-out. */
const TOP = 16;
/** The tokens' spacing step, in CSS pixels: the strips are laid out in it. */
const STEP = 4;
/** Room under the plot. */
const FOOT = STEP;
/** Each other window's strip: one step high, one step apart, one step under the plot. */
const STRIP = STEP;
const STRIP_GAP = STEP;
const STRIP_PITCH = STRIP + STRIP_GAP;
/** At most this many other windows get a strip; any more are heard, and on the account's page. */
const MAX_STRIPS = 3;
/** A character of the small type, generously, to tell whether words fit: marks like ↻ run wide. */
const MICRO_CHAR = 7;
/** The small type's height above and below its baseline. */
const MICRO_ASCENT = 9;
const MICRO_DESCENT = 3;
/** The readout's padding and height: a pill of the small type. */
const READOUT_PAD = 6;
const READOUT_HEIGHT = 16;
/** The widest a pinned card runs, so every lane's card turns the same way from the pin. */
const CARD_SPAN = 230;
/** How far the readout keeps from the crosshair and from the point it reads. */
const READOUT_GAP = 8;

/** A rectangle in the lane's pixels. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Words placed in the lane: where they start, how they are anchored, and the box they take. */
interface Placed {
  x: number;
  y: number;
  textAnchor: 'start' | 'end';
  box: Box;
}

function place(x: number, y: number, textAnchor: 'start' | 'end', text: string): Placed {
  const length = text.length * MICRO_CHAR;
  const left = textAnchor === 'start' ? x : x - length;
  return { x, y, textAnchor, box: { left, right: left + length, top: y - MICRO_ASCENT, bottom: y + MICRO_DESCENT } };
}

/** Words beside a mark at `x`: to its right, or to its left when they would run past the lane's end. */
function beside(x: number, y: number, text: string, width: number, gap = 4): Placed {
  return x + gap + text.length * MICRO_CHAR > width - STEP
    ? place(x - gap, y, 'end', text)
    : place(x + gap, y, 'start', text);
}

/** Words before a mark at `x`: to its left, or to its right when they would run past the lane's start. */
function before(x: number, y: number, text: string, gap = 4): Placed {
  return x - gap - text.length * MICRO_CHAR < STEP ? place(x + gap, y, 'start', text) : place(x - gap, y, 'end', text);
}

/** One line of the readout: the figure, bright, then the rest. */
interface ReadoutLine {
  lead?: string;
  rest?: string;
}

/** A readout line as it reads: its parts joined. */
function lineText(line: ReadoutLine): string {
  return [line.lead, line.rest].filter(Boolean).join(' · ');
}

/**
 * Where the pointer's readout goes: beside the crosshair, flipped to its left
 * near the lane's end, above or below the point it reads, whichever has more
 * room, and always inside the lane.
 */
function readoutBox(cx: number, cy: number, w: number, h: number, width: number, height: number): Box {
  const right = cx + READOUT_GAP;
  const left = right + w > width ? cx - READOUT_GAP - w : right;
  const x = Math.min(Math.max(left, 0), Math.max(0, width - w));
  const above = cy >= height - cy;
  const top = above ? cy - READOUT_GAP - h : cy + READOUT_GAP;
  const y = Math.min(Math.max(top, 0), Math.max(0, height - h));
  return { left: x, top: y, right: x + w, bottom: y + h };
}

/**
 * Where a pinned card goes: every lane's card in one column, the same way
 * from the pin (right of it, or all left of it near the lane's end, judged by
 * the widest a card is), centred in its lane so it never crosses into the next.
 */
function cardBox(cx: number, w: number, h: number, width: number, height: number): Box {
  const left = cx + READOUT_GAP + CARD_SPAN > width ? cx - READOUT_GAP - w : cx + READOUT_GAP;
  const x = Math.min(Math.max(left, 0), Math.max(0, width - w));
  const y = Math.max(0, (height - h) / 2);
  return { left: x, top: y, right: x + w, bottom: y + h };
}

interface Scale {
  x: (time: number) => number;
  y: (used: number) => number;
  /** The time at a distance across the lane. */
  at: (x: number) => number;
}

function scaleFor(span: Span, width: number, top: number, bottom: number): Scale {
  const length = Math.max(1, span.end - span.start);
  return {
    x: time => (Math.min(Math.max(time - span.start, 0), length) / length) * width,
    // A window run over stops at the top; the figure beside it says how far.
    y: used => bottom - Math.min(1, Math.max(0, used)) * (bottom - top),
    at: x => span.start + (x / width) * length,
  };
}

function linePath(points: readonly SparkPoint[], { x, y }: Scale): string {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${x(point.time).toFixed(1)} ${y(point.value).toFixed(1)}`)
    .join(' ');
}

function areaPath(points: readonly SparkPoint[], scale: Scale, floor: number): string {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return '';
  return `${linePath(points, scale)} L${scale.x(last.time).toFixed(1)} ${floor} L${scale.x(first.time).toFixed(1)} ${floor} Z`;
}

/** A limit's recorded usage inside the span, up to now, ending at where it stands now. */
function recorded(
  trends: readonly UsageTrend[],
  accountId: string,
  limit: Limit,
  span: Span,
  now: number
): SparkPoint[] {
  const points = (trends.find(trend => trend.accountId === accountId && trend.limitId === limit.id)?.points ?? [])
    .map(point => ({ time: Date.parse(point.at), value: point.usedFraction }))
    .filter(point => point.time >= span.start && point.time < now);
  if (points.length === 0 || limit.usedFraction === undefined) return points;
  return [...points, { time: now, value: limit.usedFraction }];
}

/** A window's tag without the length the main window already says: `Fable`, not `7d Fable`. */
function shortTag(limit: Limit, primary: Limit | undefined): string {
  const tag = limitTag(limit);
  const length = primary ? limitTag(primary).split(' ')[0] : undefined;
  return length && tag.startsWith(`${length} `) ? tag.slice(length.length + 1) : tag;
}

/** Text with a halo of the lane's ground, so a line passing behind it never strikes it through. */
const haloProps = { strokeWidth: 3, paintOrder: 'stroke', strokeLinejoin: 'round' } as const;

/** Whether a forecast climbs while the account is held: it is from before that. */
function predates(forecast: LimitForecast, used: number, heldUntil: number): boolean {
  return forecast.points.some(point => Date.parse(point.at) <= heldUntil && point.p50 > used + 0.005);
}

/** A held window's path: level where it stands, to its reset or the lane's end, with no band. */
function level(used: number, now: number, until: number, forecast: LimitForecast): Ahead {
  const points = [
    { time: now, value: used },
    { time: Math.max(now, until), value: used },
  ];
  return { points, p90: points, p10: points, basis: basisWords(forecast) };
}

/** What a window is heading for, in a sentence for a screen reader. */
function said(limit: Limit, path: Ahead, paused: boolean, now: number): string {
  const name = shortLimitLabel(limit);
  if ((limit.usedFraction ?? 0) >= 1) {
    return path.refillAt === undefined
      ? `${name} is spent until it resets.`
      : `${name} is spent until the gateway spends its saved reset.`;
  }
  if (paused) return `${name}: paused, so it holds at ${formatPercent(limit.usedFraction ?? 0)}.`;
  const resetsAt = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt);
  if (path.spentAt !== undefined) {
    const reset = resetsAt === undefined ? '' : `, ${formatShort(resetsAt - path.spentAt)} before it resets`;
    return `${name}: at this pace it runs out in ${formatShort(path.spentAt - now)}${reset}; ${path.basis}.`;
  }
  const may = path.mayRunOutAt === undefined ? '' : `, and may run out in ${formatShort(path.mayRunOutAt - now)}`;
  if (path.resetAt !== undefined && path.atReset !== undefined) {
    return `${name}: at this pace it reaches ${formatPercent(path.atReset)} by its reset in ${formatShort(path.resetAt - now)}${may}; ${path.basis}.`;
  }
  return `${name}: at this pace it stays clear of its limit for now${may}; ${path.basis}.`;
}

const severityWords: Record<ReturnType<typeof limitSeverity>, string> = {
  normal: '',
  warn: ', near its limit',
  danger: ', spent',
};

/** Another window in a sentence: its share, marked in words when in trouble, and when it resets. */
function saidWindow(limit: Limit, now: number): string {
  const name = shortLimitLabel(limit);
  if (limit.usedFraction === undefined) return `${name}: not reported`;
  const reset = limit.resetsAt === undefined ? '' : `, resets in ${formatShort(Date.parse(limit.resetsAt) - now)}`;
  return `${name}: ${formatPercent(limit.usedFraction)} used${severityWords[limitSeverity(limit)]}${reset}`;
}

/** Another window's share at a moment: recorded before now, where it stands after, nothing after its reset. */
function stripAt(limit: Limit, points: readonly SparkPoint[], time: number, now: number): number | undefined {
  if (time <= now) return valueAlong(points, time);
  // Ahead, it stands where it is now until it resets; past that nothing is known of it.
  const resetsAt = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt);
  return resetsAt !== undefined && time >= resetsAt ? undefined : limit.usedFraction;
}

/**
 * Another window as a thin strip under the lane: each stretch as deep as it
 * was used, hatched in red where it was spent; ahead, where it stands now,
 * faint, to a tick at its reset. Its name and share are read where the
 * pointer is, and heard.
 */
function Strip({
  limit,
  points,
  row,
  scale,
  now,
  span,
  tone,
  spentFill,
}: {
  limit: Limit;
  points: readonly SparkPoint[];
  row: number;
  scale: Scale;
  now: number;
  span: Span;
  tone: ProviderTone;
  /** The hatch that marks a spent stretch, so it never rests on colour alone. */
  spentFill: string;
}): JSX.Element {
  const used = limit.usedFraction ?? 0;
  const spent = limitSeverity(limit) === 'danger';
  const resetsAt = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt);
  const until = Math.min(resetsAt ?? span.end, span.end);
  const nowX = scale.x(now);

  return (
    <g data-strip={limit.id} data-spent={spent || undefined}>
      <rect x={0} y={row} width={nowX} height={STRIP} className={tone.track} />
      {points.slice(0, -1).map((point, index) => {
        const next = points[index + 1]!;
        const from = scale.x(point.time);
        const width = scale.x(next.time) - from;
        if (width <= 0 || point.value <= 0) return null;
        return point.value >= 1 ? (
          <rect key={point.time} x={from} y={row} width={width + 0.5} height={STRIP} fill={spentFill} />
        ) : (
          <rect
            key={point.time}
            x={from}
            y={row}
            width={width + 0.5}
            height={STRIP}
            fillOpacity={Math.max(0.15, point.value)}
            className={tone.fill}
          />
        );
      })}
      {until > now &&
        (spent ? (
          <rect x={nowX} y={row} width={scale.x(until) - nowX} height={STRIP} fill={spentFill} />
        ) : (
          <rect
            x={nowX}
            y={row}
            width={scale.x(until) - nowX}
            height={STRIP}
            fillOpacity={Math.max(0.12, used * 0.45)}
            className={tone.fill}
          />
        ))}
      {resetsAt !== undefined && resetsAt <= span.end && resetsAt > now && (
        <line
          x1={scale.x(resetsAt)}
          x2={scale.x(resetsAt)}
          y1={row}
          y2={row + STRIP}
          strokeWidth="1.5"
          className="stroke-muted"
        />
      )}
    </g>
  );
}

/** A provider's requests an hour through the gateway, for an account that reports no window. */
function trafficBars(
  traffic: TrafficSeries | undefined,
  provider: string,
  span: Span,
  now: number
): { time: number; end: number; requests: number }[] {
  const series = traffic?.providers.find(entry => entry.provider === provider);
  if (!traffic || !series) return [];
  const start = Date.parse(traffic.start);
  const step = traffic.stepSeconds * 1000;
  return series.requests
    .map((requests, index) => ({ time: start + index * step, end: start + (index + 1) * step, requests }))
    .filter(bar => bar.requests > 0 && bar.end > span.start && bar.time < now);
}

/**
 * One account's lane on the shared timeline. On the left of now, what its
 * main window used, a line over its glow on a scale of nothing to all of
 * it; at now a bold line; on the right, the forecast: dashed at its pace,
 * level while paused or blocked (hatched), to 100% where it would run out
 * (flagged, the dead time after it hatched in red) and down to nothing at
 * its reset, or where the gateway likely spends a saved one. Its other windows are strips along the foot, each stretch as
 * deep as it was used. An account with no window draws its provider's
 * traffic instead. Pointing anywhere reads every lane at that moment.
 */
export function UsageLane({
  account,
  trends,
  span,
  now,
  paused,
  forecast,
  cursor,
  onCursor,
  pinned = false,
  onPin,
  traffic,
}: UsageLaneProps): JSX.Element {
  const id = useId();
  const [box, { width, height }] = useElementSize<HTMLDivElement>({ width: 960, height: 96 });
  const tone = providerTone(account.provider);
  const view = viewAccount(account, trends, now);
  const primary = primaryLimit(account.limits);
  const used = primary?.usedFraction;

  // Every other window is heard; those that report a share are drawn too.
  const windows = view.limits.map(entry => entry.limit).filter(limit => limit !== primary);
  const others = windows.filter(limit => limit.usedFraction !== undefined).slice(0, MAX_STRIPS);
  const bottom = height - FOOT - others.length * STRIP_PITCH;
  const stripRow = (index: number): number => bottom + STRIP_GAP + index * STRIP_PITCH;
  const scale = scaleFor(span, width, TOP, bottom);
  const nowX = scale.x(now);

  const past = primary ? recorded(trends, account.id, primary, span, now) : [];
  const blockedUntil = limitBlockedUntil(account, primary?.id, now);
  const resetsAt = primary?.resetsAt === undefined ? undefined : Date.parse(primary.resetsAt);
  // Held (paused, or blocked by omp) it uses nothing: never a climb or a run-out, whatever a
  // forecast from before said, only level to its reset. One that knows of it climbs once a block
  // lifts, and drops where a saved reset is spent, which a pause does not stop.
  const heldUntil = paused ? Infinity : blockedUntil;
  const outdated = heldUntil !== undefined && forecast !== undefined && predates(forecast, used ?? 0, heldUntil);
  const read =
    primary && used !== undefined && forecast
      ? outdated
        ? level(used, now, Math.min(resetsAt ?? span.end, span.end), forecast)
        : ahead(forecast, resetsAt, now)
      : undefined;
  // A forecast from before the plan of a reset runs out where that reset is now spent first.
  const seat = { ...account, paused };
  const path =
    read && read.refillAt === undefined && refillsFirst(seat, primary?.id, now)
      ? { ...read, spentAt: undefined, mayRunOutAt: undefined }
      : read;
  const spent = used !== undefined && used >= 1;
  const deadFrom = spent ? now : path?.spentAt;
  const deadTo = Math.min(resetsAt ?? span.end, (spent ? path?.refillAt : undefined) ?? span.end, span.end);
  // Held: paused to the lane's end, or blocked until omp lifts it; nothing is used meanwhile.
  const heldTo = paused ? span.end : blockedUntil;
  // A reset the gateway is on its way to spend is no trouble: a quiet mark at its latest moment, not an alarm.
  const outlook = resetOutlook(account, now, planOnTrack(seat, now));
  const planned = planMark(seat, now);
  const priority = priorityMark(seat, now);
  const lapsingAt = outlook.lapsingAt;
  const mainTag = primary ? limitTag(primary) : '';
  const bars = primary ? [] : trafficBars(traffic, account.provider, span, now);
  const most = Math.max(1, ...bars.map(bar => bar.requests));
  const day = bars.filter(bar => bar.time >= now - 86_400_000).reduce((total, bar) => total + bar.requests, 0);

  const cursorIn = cursor !== undefined && cursor >= span.start && cursor <= span.end ? cursor : undefined;
  // From when it is spent (or forecast to be) to its reset, the window reads as all of it, out.
  const out =
    cursorIn !== undefined && cursorIn > now && deadFrom !== undefined && cursorIn >= deadFrom && cursorIn < deadTo;
  const reading =
    cursorIn === undefined
      ? undefined
      : out
        ? 1
        : cursorIn <= now
          ? valueAlong(past, cursorIn)
          : path
            ? valueAlong(path.points, cursorIn)
            : undefined;
  const band =
    cursorIn !== undefined && cursorIn > now && path
      ? [valueAlong(path.p10, cursorIn), valueAlong(path.p90, cursorIn)]
      : [];

  // Where the pointer is, one readout: the main window's share; pinned, every other window's too.
  const main =
    reading === undefined
      ? undefined
      : `${formatPercent(reading)}${out ? ' out' : cursorIn !== undefined && cursorIn > now ? ' forecast' : ''}`;
  // Ahead of now, how long from the moment read until a window resets: what is known of its
  // reset is where it is now, so the past has none.
  const resetIn = (limit: Limit | undefined): number | undefined => {
    const resetsAt = limit?.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt);
    return cursorIn === undefined || cursorIn <= now || resetsAt === undefined || resetsAt <= cursorIn
      ? undefined
      : resetsAt - cursorIn;
  };
  // Each other window at the moment, drawn or not; one with nothing recorded then still says
  // so, so an account's windows always read side by side.
  const strips =
    cursorIn === undefined
      ? []
      : windows.slice(0, MAX_STRIPS).map(limit => ({
          tag: shortTag(limit, primary),
          value: stripAt(limit, recorded(trends, account.id, limit, span, now), cursorIn, now),
          resetIn: resetIn(limit),
          main: false,
        }));
  const [low, high] = band;
  const basisNote = cursorIn !== undefined && cursorIn > now && path && reading !== undefined ? path.basis : undefined;

  // Pointing, the readout is one line, the figure alone (or, with none, the first other window
  // known), so the lanes stay quiet. Pinned, it is a card of every window (`LaneCard`); a card of
  // nothing known is not drawn.
  const firstKnown = strips.find(strip => strip.value !== undefined);
  const pill: ReadoutLine | undefined =
    main !== undefined
      ? { lead: main }
      : firstKnown
        ? { rest: `${firstKnown.tag} ${formatPercent(firstKnown.value ?? 0)}` }
        : undefined;
  const card: CardModel | undefined =
    pinned && cursorIn !== undefined && (reading !== undefined || firstKnown)
      ? {
          kind: out ? 'out' : cursorIn > now ? 'forecast' : 'recorded',
          note: basisNote,
          rows: [
            ...(primary
              ? [
                  {
                    tag: limitTag(primary).split(' ')[0] ?? '',
                    value: reading,
                    ...(low !== undefined && high !== undefined && high - low >= 0.01 ? { low, high } : {}),
                    resetIn: resetIn(primary),
                    main: true,
                  },
                ]
              : []),
            ...strips,
          ],
        }
      : undefined;
  const layout = card && cardLayout(card, width);
  const readoutAt = cursorIn === undefined ? undefined : scale.x(cursorIn);
  const readoutY = reading === undefined ? (TOP + bottom) / 2 : scale.y(reading);
  const readout =
    readoutAt === undefined
      ? undefined
      : layout
        ? cardBox(readoutAt, layout.width, layout.height, width, height)
        : pill
          ? readoutBox(
              readoutAt,
              readoutY,
              lineText(pill).length * MICRO_CHAR + 2 * READOUT_PAD,
              READOUT_HEIGHT,
              width,
              height
            )
          : undefined;
  // A lane's own words step aside for the readout: hidden where it would land on them.
  const shown = (placed: Placed): number => (readout && overlaps(placed.box, readout) ? 0 : 1);

  // The lane's own words, placed so they keep inside it and off each other.
  const runOutLabel =
    path?.spentAt !== undefined
      ? { text: `■ out ${formatShort(path.spentAt - now)}`, at: path.spentAt, may: false }
      : path?.mayRunOutAt !== undefined
        ? { text: `▲ may run out ${formatShort(path.mayRunOutAt - now)}`, at: path.mayRunOutAt, may: true }
        : undefined;
  const runOutBeyond = runOutLabel !== undefined && runOutLabel.at > span.end;
  const runOutText = runOutLabel && (runOutBeyond ? `${runOutLabel.text} →` : runOutLabel.text);
  const runOutPlaced =
    runOutLabel &&
    runOutText &&
    (runOutBeyond
      ? place(width - STEP, TOP - 5, 'end', runOutText)
      : before(scale.x(runOutLabel.at), TOP - 5, runOutText));
  const resetText =
    resetsAt === undefined || resetsAt <= now
      ? undefined
      : resetsAt <= span.end
        ? `${mainTag} ↻ ${formatShort(resetsAt - now)}`
        : `${mainTag} ↻ in ${formatShort(resetsAt - now)} →`;
  let resetPlaced =
    resetText === undefined || resetsAt === undefined
      ? undefined
      : resetsAt <= span.end
        ? beside(scale.x(resetsAt), TOP - 5, resetText, width)
        : place(width - STEP, TOP - 5, 'end', resetText);
  // Should the reset's words meet the run-out's, they drop to the line under.
  if (resetPlaced && resetText && runOutPlaced && overlaps(resetPlaced.box, runOutPlaced.box)) {
    resetPlaced = place(resetPlaced.x, TOP - 5 + MICRO_ASCENT + MICRO_DESCENT, resetPlaced.textAnchor, resetText);
  }
  const heldText =
    heldTo !== undefined && heldTo > now
      ? paused
        ? 'paused · holds'
        : `blocked ${formatShort(heldTo - now)} · holds`
      : undefined;
  let heldPlaced = heldText ? beside(nowX, bottom - 6, heldText.toUpperCase(), width, 6) : undefined;
  // One that would refill the window it runs out of first is best spent then: one instruction, not two dates.
  const onceOut =
    lapsingAt !== undefined &&
    path?.spentAt !== undefined &&
    path.spentAt < lapsingAt &&
    outlook.lapsingReset?.clears?.includes(primary?.id ?? '');
  const spendWhen = onceOut ? 'once out' : `in ${formatShort((lapsingAt ?? now) - now)}`;
  const lapsingText =
    lapsingAt === undefined
      ? undefined
      : outlook.lapsing === 1 && outlook.lapsingReset
        ? `▲ ${resetKind(outlook.lapsingReset)}: spend ${spendWhen}`
        : `▲ spend ${outlook.lapsing} ${spendWhen}`;
  // Quiet: words with no room between now and the lane's end are left to the row's own line.
  const plannedBeside =
    planned && planned.at <= span.end ? beside(scale.x(planned.at), bottom - 6, planned.text, width) : undefined;
  const plannedPlaced = plannedBeside && plannedBeside.box.left > nowX ? plannedBeside : undefined;
  const lapsingPlaced =
    lapsingText === undefined || lapsingAt === undefined
      ? undefined
      : lapsingAt <= span.end
        ? before(scale.x(lapsingAt), bottom - 6, lapsingText)
        : place(width - STEP, bottom - 6, 'end', `${lapsingText} →`);
  // Should the held words meet a saved reset's, they move to the line above.
  const resetWords = lapsingPlaced ?? plannedPlaced;
  if (heldPlaced && heldText && resetWords && overlaps(heldPlaced.box, resetWords.box)) {
    heldPlaced = place(
      heldPlaced.x,
      bottom - 6 - MICRO_ASCENT - MICRO_DESCENT,
      heldPlaced.textAnchor,
      heldText.toUpperCase()
    );
  }

  // On the line above where it would meet other words, and left to the row's own line where neither has room.
  const priorityPlaced =
    priority && priority.at <= span.end
      ? [bottom - 6, bottom - 6 - MICRO_ASCENT - MICRO_DESCENT]
          .map(y => beside(scale.x(priority.at), y, priority.text, width))
          .find(
            ({ box }) =>
              box.left > nowX &&
              ![resetWords, heldPlaced].some(other => other !== undefined && overlaps(other.box, box))
          )
      : undefined;

  /** The moment under the pointer, or nothing on a lane with no width. */
  const timeAt = (event: { currentTarget: SVGRectElement; clientX: number }): number | undefined => {
    const rect = event.currentTarget.getBoundingClientRect();
    return rect.width === 0 ? undefined : scale.at(((event.clientX - rect.left) / rect.width) * width);
  };
  const onPointerMove = (event: PointerEvent<SVGRectElement>): void => {
    const time = timeAt(event);
    if (time !== undefined) onCursor?.(time);
  };

  const hatch = (key: string, className: string): JSX.Element => (
    <pattern id={`${id}-${key}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" strokeWidth="2" className={className} />
    </pattern>
  );

  return (
    <div ref={box} className="relative size-full min-h-16 lg:min-h-20">
      {/* What the drawing says, for a screen reader: every window with its share and reset, where the
          main one is heading, and a saved reset that must be spent. */}
      <div className="sr-only">
        {primary && used !== undefined && (
          <p>
            {shortLimitLabel(primary)}: {formatPercent(used)} used
            {resetsAt !== undefined && resetsAt > now ? `, resets in ${formatShort(resetsAt - now)}` : ''}.
          </p>
        )}
        {primary && path && <p>{said(primary, path, paused, now)}</p>}
        {windows.length > 0 && (
          <ul aria-label="Other windows">
            {windows.map(limit => (
              <li key={limit.id}>{saidWindow(limit, now)}</li>
            ))}
          </ul>
        )}
        {priority && <p>The gateway gives it {priority.text}, to fill it before its saved reset is spent.</p>}
        {planned && <p>The gateway plans to spend its {planned.text} at the latest.</p>}
        {lapsingAt !== undefined && (
          <p>
            Saved {outlook.lapsing === 1 ? 'reset' : 'resets'}: spend{' '}
            {outlook.lapsing === 1 && outlook.lapsingReset ? `the ${resetKind(outlook.lapsingReset)}` : outlook.lapsing}{' '}
            within {formatShort(lapsingAt - now)}, before its window resets, or lose it.
          </p>
        )}
      </div>
      <svg
        aria-hidden="true"
        data-testid="lane"
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 block size-full touch-pan-y overflow-visible"
      >
        <defs>
          <linearGradient id={`${id}-glow`} x1="0" y1="0" x2="0" y2="1" className={tone.glow}>
            <stop offset="0" stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.15" />
          </linearGradient>
          {hatch('held', paused ? 'stroke-warn' : 'stroke-danger')}
          {hatch('dead', 'stroke-danger')}
        </defs>

        {/* The forecast side sits on a ground a step up from the record. */}
        <rect x={nowX} y={0} width={Math.max(0, width - nowX)} height={height} className="fill-raised" />

        {midnights(span.start, span.end).map(midnight => (
          <line
            key={midnight}
            x1={scale.x(midnight)}
            x2={scale.x(midnight)}
            y1={0}
            y2={height}
            strokeWidth="1"
            strokeDasharray="2 4"
            className="stroke-border"
          />
        ))}

        {(primary || bars.length === 0) && (
          <>
            <line x1={0} x2={width} y1={scale.y(1)} y2={scale.y(1)} strokeDasharray="4 4" className="stroke-border" />
            <line x1={0} x2={width} y1={scale.y(0)} y2={scale.y(0)} className="stroke-border" />
          </>
        )}

        {/* Held: paused or blocked, nothing used until it lifts. */}
        {heldTo !== undefined && heldTo > now && (
          <g data-testid="held">
            <rect
              x={nowX}
              y={TOP}
              width={scale.x(heldTo) - nowX}
              height={bottom - TOP}
              fill={`url(#${id}-held)`}
              fillOpacity="0.35"
            />
            {heldPlaced && (
              <text
                x={heldPlaced.x}
                y={heldPlaced.y}
                textAnchor={heldPlaced.textAnchor}
                opacity={shown(heldPlaced)}
                {...haloProps}
                className={clsx('stroke-raised text-micro uppercase', paused ? 'fill-warn' : 'fill-danger')}
              >
                {heldText}
              </text>
            )}
          </g>
        )}

        {/* Spent: from when it runs out (or now) until it resets, the account is dead weight. */}
        {deadFrom !== undefined && deadTo > deadFrom && (
          <rect
            data-testid="dead"
            x={scale.x(deadFrom)}
            y={TOP}
            width={scale.x(deadTo) - scale.x(deadFrom)}
            height={bottom - TOP}
            fill={`url(#${id}-dead)`}
            fillOpacity="0.4"
          />
        )}

        {past.length > 1 && (
          <>
            <path d={areaPath(past, scale, bottom)} fill={`url(#${id}-glow)`} />
            <path
              d={linePath(past, scale)}
              fill="none"
              strokeWidth="1.75"
              strokeLinejoin="round"
              className={tone.line}
            />
          </>
        )}

        {path && path.p90.length > 1 && (
          <path
            data-testid="band"
            d={`${linePath(clipPath(path.p90, span.end), scale)} ${linePath([...clipPath(path.p10, span.end)].reverse(), scale).replace(/^M/, 'L')} Z`}
            fillOpacity="0.18"
            className={tone.fill}
          />
        )}
        {path && path.points.length > 1 && (
          <path
            data-testid="forecast"
            d={linePath(clipPath(path.points, span.end), scale)}
            fill="none"
            strokeWidth="1.75"
            strokeDasharray="5 4"
            strokeLinejoin="round"
            className={tone.line}
          />
        )}

        {bars.map(bar => {
          const x = scale.x(bar.time);
          const barHeight = Math.max(1, (bar.requests / most) * (bottom - TOP));
          return (
            <rect
              key={bar.time}
              x={x}
              y={bottom - barHeight}
              width={Math.max(1, scale.x(bar.end) - x - 0.5)}
              height={barHeight}
              className={tone.fill}
              fillOpacity="0.7"
            />
          );
        })}

        {/* The run-out, flagged in words to its left; the reset, a line with its countdown to its right. */}
        {runOutLabel && (
          <g data-testid="runout">
            {!runOutBeyond && (
              <line
                x1={scale.x(runOutLabel.at)}
                x2={scale.x(runOutLabel.at)}
                y1={TOP - 4}
                y2={bottom}
                strokeWidth="1.5"
                strokeDasharray={runOutLabel.may ? '2 2' : undefined}
                className={runOutLabel.may ? 'stroke-warn' : 'stroke-danger'}
              />
            )}
            {runOutPlaced && (
              <text
                x={runOutPlaced.x}
                y={runOutPlaced.y}
                textAnchor={runOutPlaced.textAnchor}
                opacity={shown(runOutPlaced)}
                {...haloProps}
                className={clsx(
                  'stroke-raised text-micro font-semibold',
                  runOutLabel.may ? 'fill-warn' : 'fill-danger'
                )}
              >
                {runOutText}
              </text>
            )}
          </g>
        )}
        {resetsAt !== undefined && resetsAt > now && (
          <g data-testid="reset">
            {resetsAt <= span.end ? (
              <>
                <line
                  x1={scale.x(resetsAt)}
                  x2={scale.x(resetsAt)}
                  y1={TOP - 4}
                  y2={bottom}
                  strokeWidth="1.5"
                  className="stroke-foreground"
                />
              </>
            ) : null}
            {resetPlaced && (
              <MarkedText
                x={resetPlaced.x}
                y={resetPlaced.y}
                anchor={resetPlaced.textAnchor}
                before={mainTag}
                after={resetsAt <= span.end ? formatShort(resetsAt - now) : `in ${formatShort(resetsAt - now)} →`}
                opacity={shown(resetPlaced)}
                className={resetsAt <= span.end ? 'fill-foreground text-foreground' : 'fill-muted text-muted'}
              />
            )}
          </g>
        )}
        {priority && priorityPlaced && (
          <g data-testid="priority-from">
            <line
              x1={scale.x(priority.at)}
              x2={scale.x(priority.at)}
              y1={priorityPlaced.y - MICRO_ASCENT}
              y2={bottom}
              strokeWidth="1"
              className="stroke-info"
            />
            <text
              x={priorityPlaced.x}
              y={priorityPlaced.y}
              textAnchor={priorityPlaced.textAnchor}
              opacity={shown(priorityPlaced)}
              {...haloProps}
              className="fill-info stroke-raised text-micro"
            >
              {priority.text}
            </text>
          </g>
        )}
        {planned && planned.at <= span.end && (
          <g data-testid="planned-reset">
            <line
              x1={scale.x(planned.at)}
              x2={scale.x(planned.at)}
              y1={TOP - 4}
              y2={bottom}
              strokeWidth="1"
              strokeDasharray="2 2"
              className="stroke-muted"
            />
            {plannedPlaced && (
              <text
                x={plannedPlaced.x}
                y={plannedPlaced.y}
                textAnchor={plannedPlaced.textAnchor}
                opacity={shown(plannedPlaced)}
                {...haloProps}
                className="fill-muted stroke-raised text-micro"
              >
                {planned.text}
              </text>
            )}
          </g>
        )}
        {lapsingAt !== undefined && (
          <g data-testid="lapsing">
            {lapsingAt <= span.end && (
              <line
                x1={scale.x(lapsingAt)}
                x2={scale.x(lapsingAt)}
                y1={TOP - 4}
                y2={bottom}
                strokeWidth="1.5"
                strokeDasharray="2 2"
                className="stroke-warn"
              />
            )}
            {lapsingPlaced && (
              <text
                x={lapsingPlaced.x}
                y={lapsingPlaced.y}
                textAnchor={lapsingPlaced.textAnchor}
                opacity={shown(lapsingPlaced)}
                {...haloProps}
                className="fill-warn stroke-raised text-micro"
              >
                {lapsingAt > span.end ? `${lapsingText} →` : lapsingText}
              </text>
            )}
          </g>
        )}

        {others.map((limit, index) => (
          <Strip
            key={limit.id}
            limit={limit}
            points={recorded(trends, account.id, limit, span, now)}
            row={stripRow(index)}
            scale={scale}
            now={now}
            span={span}
            tone={tone}
            spentFill={`url(#${id}-dead)`}
          />
        ))}

        {!primary &&
          (bars.length > 0 ? (
            <text x={6} y={TOP - 4} {...haloProps} className="fill-muted stroke-surface text-micro">
              {nowX > 480
                ? `No usage window · ${providerName(account.provider)} requests an hour through the gateway · ${formatCount(day)} in 24h`
                : `Requests an hour · ${formatCount(day)} in 24h`}
            </text>
          ) : (
            <text
              x={nowX - 8}
              y={(TOP + bottom) / 2}
              textAnchor="end"
              dominantBaseline="central"
              className="fill-muted text-micro"
            >
              No usage window reported
            </text>
          ))}
        {primary && past.length < 2 && (
          <text
            x={nowX - 8}
            y={(TOP + bottom) / 2}
            textAnchor="end"
            dominantBaseline="central"
            className="fill-muted text-micro"
          >
            Nothing recorded yet
          </text>
        )}

        {/* Now: a bold line through every lane, and the dot where the record ends. */}
        <line x1={nowX} x2={nowX} y1={0} y2={height} strokeWidth="2" className="stroke-foreground" />
        {used !== undefined && (
          <circle cx={nowX} cy={scale.y(used)} r="4.5" strokeWidth="2" className={clsx('stroke-surface', tone.fill)} />
        )}

        {cursorIn !== undefined && (
          <g data-testid="cursor" data-pinned={pinned || undefined}>
            <line
              x1={scale.x(cursorIn)}
              x2={scale.x(cursorIn)}
              y1={0}
              y2={height}
              strokeWidth={pinned ? 1.5 : 1}
              className={pinned ? 'stroke-accent' : 'stroke-border-strong'}
            />
            {reading !== undefined && (
              <circle
                cx={scale.x(cursorIn)}
                cy={scale.y(reading)}
                r="3.5"
                strokeWidth="2"
                className={clsx('stroke-surface', tone.fill)}
              />
            )}
            {/* One readout, on a pill or card of the surface so no line passes through its words. */}
            {readout && (
              <g data-testid="readout">
                {card && layout ? (
                  <LaneCard model={card} layout={layout} left={readout.left} top={readout.top} tone={tone} />
                ) : (
                  pill && (
                    <>
                      <rect
                        x={readout.left}
                        y={readout.top}
                        width={readout.right - readout.left}
                        height={READOUT_HEIGHT}
                        rx="3"
                        strokeWidth="1"
                        className="fill-surface stroke-border-strong"
                      />
                      <text
                        x={readout.left + READOUT_PAD}
                        y={readout.top + READOUT_HEIGHT / 2}
                        dominantBaseline="central"
                        className="fill-muted text-micro tabular-nums"
                      >
                        {pill.lead && <tspan className="fill-foreground font-semibold">{pill.lead}</tspan>}
                        {pill.rest}
                      </text>
                    </>
                  )
                )}
              </g>
            )}
          </g>
        )}

        {/* The whole lane is the hover target: the pointer finds a moment, never a line. A click
            (or tap) pins it on every lane. */}
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          fill="none"
          pointerEvents="all"
          className={clsx(onPin && 'cursor-pointer')}
          onClick={onPin && (event => onPin(timeAt(event)))}
          onPointerMove={onPointerMove}
          onPointerLeave={() => onCursor?.(undefined)}
        />
      </svg>
    </div>
  );
}
