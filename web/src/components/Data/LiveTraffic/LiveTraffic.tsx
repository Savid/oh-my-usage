import { useState, type JSX, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import type { TrafficWindow } from '@/api';
import { ChipSwitch } from '@/components/Data/ChipSwitch';
import { GroupMark } from '@/components/Data/GroupMark';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import { RollingNumber } from '@/components/Data/RollingNumber';
import { useBreakdown } from '@/hooks/useBreakdown';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { providerName } from '@/lib/accounts';
import { breakdownSeries, GROUP_BYS, toneLookup, type GroupBy } from '@/lib/breakdown';
import { WEEKS_PER_MONTH } from '@/lib/fleet';
import { formatPercent, formatShort, formatTime, formatUsd } from '@/lib/format';
import { liveView, nearestPoint, shareFloor } from '@/lib/live';
import { METRICS, type Metric } from '@/lib/metrics';
import { cacheShare } from '@/lib/traffic';
import { LiveChart } from '@/components/Data/LiveChart';
import type { LiveTrafficProps } from './LiveTraffic.types';

/** Traffic older than this is called out: readings come every few seconds. */
const STALE_MS = 2 * 60_000;

/** How much time the chart shows: ten minutes live, or the last hour until a minute of live points is in. */
const LIVE_SPAN_MS = 10 * 60_000;
const HOUR_SPAN_MS = 60 * 60_000;
const LIVE_MIN_POINTS = 12;

/** How many providers the legend names; the rest are added up. */
const LEGEND_MAX = 3;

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

function byId(windows: readonly TrafficWindow[], id: TrafficWindow['id']): TrafficWindow | undefined {
  return windows.find(window => window.id === id);
}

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

/** A figure on a chip, brighter than the words around it. */
function Figure({ children }: { children: ReactNode }): JSX.Element {
  return <span className="font-semibold text-foreground">{children}</span>;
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
 * A switch picks what is drawn: tokens out or in a second, the share read
 * from a cache, the cost an hour at API prices, or requests a minute, each
 * with its figure now (or at the point the pointer is on). Rates stack by
 * session, client or provider, the costliest four each in a colour and the
 * rest in grey; the cache share is one line. It opens by session when the
 * gateway keeps its request log, and by provider when it does not. Below,
 * what the last hour, day and week came to at API prices, and the switch for
 * what the traffic is broken down by. Pointing at the chart reads the moment
 * under it; clicking (or tapping) pins it, every group then named on its chip
 * and a session's chip leading to its page, until it is clicked again,
 * released, or glides off the chart. On the homepage its heading leads to the
 * Traffic page, keeping both choices.
 */
export function LiveTraffic({
  traffic,
  monthlyUsd,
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
  const groupOf = (key: string): NonNullable<typeof grouped>['groups'][number] | undefined =>
    grouped?.groups.find(group => group.key === key);

  const warming = !grouped && liveView(traffic.live).times.length < LIVE_MIN_POINTS;
  const source = grouped ? grouped.series : warming ? traffic.minutes : traffic.live;
  const span = warming ? HOUR_SPAN_MS : LIVE_SPAN_MS;
  const metrics = METRICS.map(entry => ({ ...entry, view: liveView(source, entry.id) }));
  const selected = metrics.find(entry => entry.id === metric) ?? metrics[0];
  if (!selected) throw new Error('no metrics');
  const { view } = selected;

  const last = view.times.length - 1;
  const first = view.times[0];
  const pin =
    pinnedAt === undefined || first === undefined || pinnedAt < first - view.stepMs / 2
      ? undefined
      : nearestPoint(view, pinnedAt);
  const pinned = pin !== undefined;
  const read = pin ?? (scrub !== undefined && scrub <= last ? scrub : undefined);
  const shown = read ?? last;
  const scrubbing = shown !== last;
  const figure = view.totals[shown] ?? 0;
  const parts = view.layers
    .map(layer => ({ provider: layer.provider, value: layer.rates[shown] ?? 0 }))
    .sort((one, other) => other.value - one.value);
  // Pinned, every group is named, to be picked from; otherwise the busiest few.
  const legendMax = pinned ? parts.length : LEGEND_MAX;
  const named = parts.slice(0, legendMax);
  // Rates add up; shares do not.
  const others = view.share ? 0 : parts.slice(legendMax).reduce((sum, entry) => sum + entry.value, 0);

  const age = traffic.updatedAt === undefined ? undefined : now - Date.parse(traffic.updatedAt);
  const status: Status = traffic.error ? 'down' : age === undefined ? 'waiting' : age > STALE_MS ? 'stale' : 'live';

  const hour = byId(traffic.windows, 'hour');
  const day = byId(traffic.windows, 'day');
  const week = byId(traffic.windows, 'week');
  const weekCost = week?.total.costUsd ?? 0;
  const weekPrice = monthlyUsd === undefined ? undefined : monthlyUsd / WEEKS_PER_MONTH;
  const multiple = weekPrice !== undefined && weekPrice > 0 ? weekCost / weekPrice : undefined;
  const cached = day ? cacheShare(day.total) : undefined;

  return (
    <section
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

          {pinned ? (
            <span className="pointer-events-auto flex items-center gap-1.5 text-micro tabular-nums">
              <span className="font-semibold tracking-caps text-accent uppercase">Pinned</span>
              <span className="text-muted">
                {formatTime(view.times[shown] ?? 0)}
                {scrubbing && ` · ${formatShort((view.times[last] ?? 0) - (view.times[shown] ?? 0))} before`}
              </span>
              <button
                type="button"
                onClick={() => setPinnedAt(undefined)}
                className="rounded-sm border border-border bg-surface px-1.5 text-muted hover:border-border-strong hover:text-foreground"
              >
                Release
              </button>
            </span>
          ) : scrubbing ? (
            <span className="text-micro text-muted tabular-nums">
              {formatTime(view.times[shown] ?? 0)} · {formatShort((view.times[last] ?? 0) - (view.times[shown] ?? 0))}{' '}
              before · click to pin
            </span>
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
                {age === undefined ? 'no reading yet' : `read ${formatShort(age)} ago`} ·{' '}
                {warming ? 'last hour by minute' : 'last 10 min'}
                {/* A share is drawn from its floor, not from nothing, so the floor is named. */}
                {view.share && view.layers.length > 0 && ` · ${Math.round(shareFloor(view.totals) * 100)}–100%`}
              </span>
            </span>
          )}

          {/* On a narrow band the switch is one line that scrolls sideways, fading at its end. Its
              scrollbar falls in padding that the line's own height clips away. */}
          <div className="pointer-events-auto relative -mx-4 h-6 basis-full overflow-hidden lg:mx-0 lg:ml-auto lg:h-auto lg:basis-auto lg:overflow-visible">
            <div
              role="group"
              aria-label="Show"
              className="flex items-center gap-1 overflow-x-auto px-4 pb-4 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0"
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

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="flex items-baseline gap-2">
            <RollingNumber value={selected.format(figure)} className="text-display font-semibold" />
            <span className="text-caption text-muted">{selected.unit}</span>
          </p>

          {named.length > 0 && (
            <ul aria-label={`By ${by}`} className="ml-auto flex flex-wrap items-center gap-1.5">
              {named.map(entry => {
                const group = groupOf(entry.provider);
                const chip = (
                  <Chip className={clsx(group?.session && 'group-hover:border-accent group-hover:text-foreground')}>
                    {group ? (
                      // A session or client is named on its chip: its colour alone would not say which.
                      <>
                        <GroupMark group={group} />
                        <span className="max-w-28 truncate text-foreground">{group.name}</span>
                      </>
                    ) : (
                      <>
                        <ProviderIcon provider={entry.provider} decorative />
                        <span className="sr-only">{providerName(entry.provider)}</span>
                      </>
                    )}
                    <span>
                      <Figure>{selected.format(entry.value)}</Figure>
                      {selected.suffix}
                    </span>
                    {group?.session && <span aria-hidden="true">→</span>}
                  </Chip>
                );
                return (
                  <li key={entry.provider}>
                    {/* A session's chip leads to its page; pin the moment first to reach it. */}
                    {group?.session ? (
                      <Link
                        to="/sessions/$source/$sessionId"
                        params={group.session}
                        className="group pointer-events-auto block rounded-sm"
                      >
                        {/* Named by what it shows, so a voice user can say what they see. */}
                        <span className="sr-only">Open session </span>
                        {chip}
                      </Link>
                    ) : (
                      chip
                    )}
                  </li>
                );
              })}
              {others > 0 && (
                <li>
                  <Chip>
                    <span>
                      +{parts.length - legendMax} more <Figure>{selected.format(others)}</Figure>
                      {selected.suffix}
                    </span>
                  </Chip>
                </li>
              )}
            </ul>
          )}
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

        {/* What it came to, at API prices, on one chip so the chart keeps the room; and what it is broken down by. */}
        <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
          <Chip className="max-w-full">
            <span className="truncate">
              <Figure>{formatUsd(hour?.total.costUsd ?? 0)}</Figure> last hour · 24h{' '}
              <Figure>{formatUsd(day?.total.costUsd ?? 0)}</Figure> · 7d <Figure>{formatUsd(weekCost)}</Figure> at API
              prices
              {multiple !== undefined ? (
                <>
                  {' '}
                  · <Figure>{multiple >= 10 ? Math.round(multiple) : multiple.toFixed(1)}×</Figure> the subscriptions
                </>
              ) : (
                cached !== undefined && (
                  <>
                    {' '}
                    · <Figure>{formatPercent(cached)}</Figure> cached
                  </>
                )
              )}
            </span>
          </Chip>
          {logged && (
            <div className="pointer-events-auto">
              <ChipSwitch label="Break the traffic down by" options={GROUP_BYS} value={by} onChange={setBy} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
