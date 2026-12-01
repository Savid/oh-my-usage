import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { ChipSwitch } from '@/components/Data/ChipSwitch';
import { MomentList } from '@/components/Data/MomentList';
import type { MomentEntry } from '@/components/Data/MomentList/MomentList.types';
import { RollingNumber } from '@/components/Data/RollingNumber';
import { useBreakdown } from '@/hooks/useBreakdown';
import { useBreakdownSpan } from '@/hooks/useBreakdownSpan';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { providerName } from '@/lib/accounts';
import { breakdownSeries, GROUP_BYS, rowGroups, toneLookup, type GroupBy } from '@/lib/breakdown';
import { formatShort, formatTime } from '@/lib/format';
import { liveFraction, liveView, nearestPoint, pointSpan, rateOf, shareFloor } from '@/lib/live';
import { METRICS, type Metric } from '@/lib/metrics';
import { providerTone } from '@/lib/providerTones';
import { LiveChart } from '@/components/Data/LiveChart';
import type { LiveTrafficProps } from './LiveTraffic.types';

/** Traffic older than this is called out: readings come every few seconds. */
const STALE_MS = 2 * 60_000;

/** How much time the chart shows: ten minutes live, or the last hour until a minute of live points is in. */
const LIVE_SPAN_MS = 10 * 60_000;
const HOUR_SPAN_MS = 60 * 60_000;
const LIVE_MIN_POINTS = 12;

/** What a group is called, one and many. */
const NOUNS: Record<GroupBy, readonly [string, string]> = {
  session: ['session', 'sessions'],
  client: ['client', 'clients'],
  provider: ['provider', 'providers'],
};

/** How far the pinned list keeps from the pinned line, the band's figures and the window's edges, in pixels. */
const GAP = 8;

/** How tall the pinned list grows before it scrolls, in pixels: max-h-96. */
const LIST_MAX = 384;

/** How long one ring of the live dot's pulse takes. */
const PULSE = '1.6s';

type Status = 'live' | 'stale' | 'down' | 'waiting';

// A word goes with each colour, so the state never rests on colour alone.
const statusClasses: Record<Status, string> = {
  live: 'text-ok',
  stale: 'text-warn',
  down: 'text-danger',
  waiting: 'text-muted',
};

const statusWords: Record<Status, string> = {
  live: 'Live',
  stale: 'Stale',
  down: 'Not current',
  waiting: 'Waiting',
};

/** A small value on a solid chip of its own, so the chart never runs through it. */
function Chip({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return (
    <span
      className={clsx(
        'flex h-6 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-micro whitespace-nowrap text-muted tabular-nums',
        className
      )}
    >
      {children}
    </span>
  );
}

/** A dot that sends out a ring now and then while the traffic is live. */
function StatusDot({ pulsing }: { pulsing: boolean }): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 shrink-0 overflow-visible">
      {pulsing && (
        <circle cx="6" cy="6" r="3" fill="currentColor">
          <animate attributeName="r" values="3;7" dur={PULSE} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.6;0" dur={PULSE} repeatCount="indefinite" />
        </circle>
      )}
      <circle cx="6" cy="6" r="3" fill="currentColor" />
    </svg>
  );
}

// The band is a cell of the homepage's top band; the page variant fills the Traffic page's band, taller.
const variantClasses = {
  // On a narrow band the chart fills it behind the figures, under the heading and the switch.
  band: { section: 'min-h-48 lg:min-h-36', chart: 'top-18 lg:top-10' },
  // Under the page's first line in its band, which names the page: the panel's own heading is only heard.
  page: { section: 'min-h-72 lg:min-h-64', chart: 'h-48 lg:top-16 lg:h-auto' },
} as const;

/**
 * The gateway's traffic as it happens, drawn edge to edge behind its
 * figures over the last ten minutes, gliding left as each reading comes in.
 * Its first line says whether it is live, beside the switch for what it is
 * broken down by: session, client or provider. Its second line leads with the
 * figure now (or at the point the pointer is on), beside the switch for what
 * is drawn: tokens out or in a second, the share read from a cache, the cost
 * an hour at API prices, or requests a minute, each with its own figure.
 * Rates stack by group, the costliest four each in a colour and the rest in
 * grey; the cache share is one line. It opens by session when the gateway
 * keeps its request log, and by provider when it does not. Pointing at the
 * chart reads the moment under it; clicking (or tapping) pins it, and every
 * group at that moment is listed beside it, highest first, a session leading
 * to its page, until it is clicked again, released (Escape too), or glides
 * off the chart. On the homepage its heading leads to the Traffic page,
 * keeping both choices.
 */
export function LiveTraffic({
  traffic,
  now,
  variant = 'band',
  metric: chosen,
  onMetric,
  by: chosenBy,
  onBy,
}: LiveTrafficProps): JSX.Element {
  const [own, setOwn] = useState<Metric>('output');
  const metric = chosen ?? own;
  const setMetric = onMetric ?? setOwn;
  const [scrub, setScrub] = useState<number>();
  // A click pins the moment it lands on, by its time, so it holds as the chart glides on; it lets go
  // when that moment leaves the chart.
  const [pinnedAt, setPinnedAt] = useState<number>();
  const still = usePrefersReducedMotion();
  const band = variant === 'band';

  // Sessions and clients come from the gateway's request log; without it, or
  // until it answers, the traffic is by provider, as the broker counts it.
  const [ownBy, setOwnBy] = useState<GroupBy>('session');
  const wanted = chosenBy ?? ownBy;
  const setBy = onBy ?? setOwnBy;
  const breakdown = useBreakdown(wanted === 'client' ? 'client' : 'session', 'live', wanted === 'provider');
  const logged = breakdown.data?.available === true;
  const grouped =
    wanted !== 'provider' && logged && breakdown.data ? breakdownSeries(breakdown.data, wanted) : undefined;
  const by: GroupBy = grouped ? wanted : 'provider';

  const warming = !grouped && liveView(traffic.live).times.length < LIVE_MIN_POINTS;
  const source = grouped ? grouped.series : warming ? traffic.minutes : traffic.live;
  const span = warming ? HOUR_SPAN_MS : LIVE_SPAN_MS;
  const metrics = METRICS.map(entry => ({ ...entry, view: liveView(source, entry.id) }));
  const selected = metrics.find(entry => entry.id === metric) ?? metrics[0];
  if (!selected) throw new Error('no metrics');
  const { view } = selected;

  const last = view.times.length - 1;
  const first = view.times[0];
  const end = view.times[last] ?? 0;
  const pin =
    pinnedAt === undefined || first === undefined || pinnedAt < first - view.stepMs / 2
      ? undefined
      : nearestPoint(view, pinnedAt);
  const pinned = pin !== undefined;
  const read = pin ?? (scrub !== undefined && scrub <= last ? scrub : undefined);
  const shown = read ?? last;
  const scrubbing = shown !== last;
  const figure = view.totals[shown] ?? 0;
  const when = (index: number): string =>
    `${formatTime(view.times[index] ?? 0)}${index === last ? ' · now' : ` · ${formatShort(end - (view.times[index] ?? 0))} before`}`;

  // Pinned, every group at the moment is listed: providers from the broker's own
  // series, sessions and clients read from the log over the stretch the point reads.
  const moment = grouped && pin !== undefined ? pointSpan(view, pin) : undefined;
  const listed = useBreakdownSpan(by === 'client' ? 'client' : 'session', moment);
  let entries: MomentEntry[] | undefined;
  if (pin !== undefined && !grouped) {
    entries = view.layers
      .map(layer => ({
        group: {
          key: layer.provider,
          name: providerName(layer.provider),
          tone: providerTone(layer.provider),
          provider: layer.provider,
        },
        drawn: true,
        value: layer.rates[pin],
      }))
      .filter(entry => view.share || (entry.value ?? 0) > 0);
  } else if (moment && grouped && breakdown.data && listed.data) {
    const seconds = (moment.to - moment.from) / 1000;
    // A rate of nothing says nothing: a group is listed for what it did at the moment.
    entries = rowGroups(listed.data.rows, breakdown.data, grouped, by)
      .map(({ group, counts, drawn }) => ({ group, drawn, value: rateOf(counts, metric, seconds) }))
      .filter(entry => view.share || (entry.value ?? 0) > 0);
  }
  // The list floats above the page beside the pinned line, free of the band's edges: right
  // of the line where there is room, left of it where not, from under the figures down.
  const sectionRef = useRef<HTMLElement>(null);
  const figuresRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const across = pin === undefined ? undefined : liveFraction(view.times[pin] ?? 0, end, span);
  useLayoutEffect(() => {
    const float = floatRef.current;
    const section = sectionRef.current;
    const figures = figuresRef.current;
    if (!float || !section || !figures || across === undefined) return undefined;

    const place = (): void => {
      const box = section.getBoundingClientRect();
      const x = box.left + across * box.width;
      const width = float.offsetWidth;
      const left = x + GAP + width <= window.innerWidth - GAP ? x + GAP : Math.max(GAP, x - GAP - width);
      const top = Math.max(GAP, figures.getBoundingClientRect().bottom + GAP);
      float.style.left = `${left}px`;
      float.style.top = `${top}px`;
      float.style.maxHeight = `${Math.min(LIST_MAX, Math.max(160, window.innerHeight - top - GAP))}px`;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [across]);

  useEffect(() => {
    if (!pinned) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPinnedAt(undefined);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pinned]);

  const age = traffic.updatedAt === undefined ? undefined : now - Date.parse(traffic.updatedAt);
  const status: Status = traffic.error ? 'down' : age === undefined ? 'waiting' : age > STALE_MS ? 'stale' : 'live';

  return (
    <section
      ref={sectionRef}
      aria-labelledby="traffic-heading"
      className={clsx('relative flex min-w-0 flex-1 flex-col overflow-hidden', variantClasses[variant].section)}
    >
      {/* Before the first reading nothing is known, not even that it is quiet. A new
          metric is a new chart: it is drawn afresh, not glided into from the last. */}
      {traffic.updatedAt !== undefined && (
        <LiveChart
          key={`${metric} ${by}`}
          view={view}
          toneOf={grouped ? toneLookup(grouped.groups) : undefined}
          span={span}
          scrub={read}
          onScrub={setScrub}
          pinned={pinned}
          onSelect={index => setPinnedAt(pinned || index === undefined ? undefined : view.times[index])}
          className={clsx('absolute inset-x-0 bottom-0', variantClasses[variant].chart)}
        />
      )}

      {/* The figures sit over the chart and let the pointer through to it, all but the controls. */}
      <div className="pointer-events-none relative flex flex-1 flex-col gap-1 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2
            id="traffic-heading"
            className={clsx('pointer-events-auto text-body font-semibold tracking-caps uppercase', !band && 'sr-only')}
          >
            {band ? (
              <Link
                to="/traffic"
                search={{ metric, by }}
                className="group flex items-center gap-1 underline-offset-4 hover:underline"
              >
                Traffic
                <span aria-hidden="true" className="text-muted group-hover:text-foreground">
                  →
                </span>
              </Link>
            ) : (
              'Live'
            )}
          </h2>

          {/* What it is broken down by stays put, beside the heading; the words after it change as the chart is read. */}
          {logged && (
            <div className="pointer-events-auto">
              <ChipSwitch label="Break the traffic down by" options={GROUP_BYS} value={by} onChange={setBy} />
            </div>
          )}

          {pinned ? (
            <span className="text-micro text-muted tabular-nums">
              <span className="font-semibold tracking-caps text-accent uppercase">Pinned</span> {when(shown)}
            </span>
          ) : scrubbing ? (
            <span className="text-micro text-muted tabular-nums">{when(shown)} · click to pin</span>
          ) : (
            <span className="flex items-center gap-1.5 text-micro">
              <span
                data-status={status}
                className={clsx('flex items-center gap-1 font-semibold tracking-caps uppercase', statusClasses[status])}
              >
                <StatusDot pulsing={status === 'live' && !still} />
                {statusWords[status]}
              </span>
              <span className="text-muted tabular-nums">
                {/* Live is said by the dot; the reading's age only when it is late. */}
                {status !== 'live' && `${age === undefined ? 'no reading yet' : `read ${formatShort(age)} ago`} · `}
                {warming ? 'last hour by minute' : 'last 10 min'}
                {/* A share is drawn from its floor, not from nothing, so the floor is named. */}
                {view.share && view.layers.length > 0 && ` · ${Math.round(shareFloor(view.totals) * 100)}–100%`}
              </span>
            </span>
          )}
        </div>

        <div ref={figuresRef} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className="flex items-baseline gap-2">
            <RollingNumber value={selected.format(figure)} className="text-display font-semibold" />
            <span className="text-caption text-muted">{selected.unit}</span>
          </p>

          {/* On a narrow band the switch is one line that scrolls sideways, fading at its end. Its
              scrollbar falls in padding that the line's own height clips away. */}
          <div className="pointer-events-auto relative -mx-4 h-6 basis-full overflow-hidden lg:mx-0 lg:ml-auto lg:h-auto lg:basis-auto lg:overflow-visible">
            <div
              role="group"
              aria-label="Show"
              className="flex items-center gap-1 overflow-x-auto px-4 pb-4 lg:flex-wrap lg:justify-end lg:overflow-visible lg:px-0 lg:pb-0"
            >
              {metrics.map(entry => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={entry.id === metric}
                  onClick={() => setMetric(entry.id)}
                  className={clsx(
                    'flex h-6 shrink-0 items-center gap-1.5 rounded-sm border bg-surface px-2 text-micro whitespace-nowrap tabular-nums',
                    entry.id === metric
                      ? 'border-accent text-foreground'
                      : 'border-border text-muted hover:border-border-strong hover:text-foreground'
                  )}
                >
                  <span className="tracking-caps uppercase">{entry.name}</span>
                  <span className="font-semibold text-foreground">
                    {entry.format(entry.view.totals[shown] ?? 0)}
                    {entry.suffix}
                  </span>
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-surface lg:hidden"
            />
          </div>
        </div>

        {traffic.error && (
          <p role="alert" className="pointer-events-auto self-start">
            <Chip className="max-w-full text-danger">
              <span className="truncate">
                The broker is not answering, so this is not current
                {age !== undefined && `: last read ${formatShort(age)} ago`}. {traffic.error}
              </span>
            </Chip>
          </p>
        )}
      </div>

      {pin !== undefined &&
        createPortal(
          <div ref={floatRef} className="fixed z-50 flex max-h-96 w-80 flex-col">
            <MomentList
              title={when(pin)}
              entries={entries}
              noun={NOUNS[by]}
              format={selected.format}
              suffix={selected.suffix}
              adds={!view.share}
              failed={listed.isError}
              onRelease={() => setPinnedAt(undefined)}
            />
          </div>,
          document.body
        )}
    </section>
  );
}
