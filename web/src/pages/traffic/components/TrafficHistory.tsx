import { useEffect, useRef, useState, type JSX } from 'react';
import type { Traffic } from '@/api';
import { Floating } from '@/components/Data/Floating';
import { MomentList } from '@/components/Data/MomentList';
import type { MomentEntry } from '@/components/Data/MomentList/MomentList.types';
import { TrafficBars } from '@/components/Data/TrafficBars';
import { useBreakdownSpan } from '@/hooks/useBreakdownSpan';
import { useBreakdown } from '@/hooks/useBreakdown';
import {
  breakdownSeries,
  lastSteps,
  onlyGroup,
  providerSeries,
  rowGroups,
  type GroupBy,
  type GroupedSeries,
} from '@/lib/breakdown';
import { formatClock, formatDateTime } from '@/lib/format';
import { metricInfo, valueIn } from '@/lib/metrics';
import { providerTone } from '@/lib/providerTones';
import { providerName } from '@/lib/accounts';
import { TrafficLegend } from './TrafficLegend';
import type { LegendRow } from './TrafficLegend.types';
import type { HistoryRange, TrafficHistoryProps } from './TrafficHistory.types';

/** How long a step of the request log's breakdown is, in each stretch. */
const STEP_MS: Record<HistoryRange, number> = { hour: 60_000, day: 900_000, week: 3_600_000 };

/** What a group is called, one and many. */
const NOUNS: Record<GroupBy, readonly [string, string]> = {
  session: ['session', 'sessions'],
  client: ['client', 'clients'],
  provider: ['provider', 'providers'],
};

const RANGE_WORDS: Record<HistoryRange, { step: string; span: string }> = {
  hour: { step: 'minute', span: 'last hour' },
  day: { step: 'quarter hour', span: 'last 24 hours' },
  week: { step: 'hour', span: 'last 7 days' },
};

/** The broker's series and totals by provider for a stretch. */
function byProvider(traffic: Traffic, range: HistoryRange): { grouped: GroupedSeries; rows: LegendRow[] } {
  const series = range === 'hour' ? traffic.minutes : range === 'day' ? lastSteps(traffic.hours, 24) : traffic.hours;
  const grouped = providerSeries(series);
  const window = traffic.windows.find(entry => entry.id === range);
  const rows = (window?.providers ?? []).map(entry => ({
    group: {
      key: entry.provider,
      name: providerName(entry.provider),
      tone: providerTone(entry.provider),
      provider: entry.provider,
    },
    counts: entry.counts,
    drawn: true,
  }));
  return { grouped, rows };
}

/**
 * The traffic over a stretch of time as bars, broken down by session, client
 * or provider, the four costliest each in a colour and the rest in grey, with
 * its legend under it as a table of every group in the stretch. Picking a
 * line of the table draws that group alone. Sessions and clients are read
 * from the gateway's request log, which holds the hour by minute, the day by
 * quarter hour and the week by hour from when oh-my-usage began to read it.
 */
export function TrafficHistory({ traffic, by: asked, metric, range, accountId }: TrafficHistoryProps): JSX.Element {
  // By provider needs the broker's own counts; without them, by session.
  const by: GroupBy = asked === 'provider' && !traffic ? 'session' : asked;
  const [isolated, setIsolated] = useState<{ key: string; by: GroupBy } | undefined>();
  const breakdown = useBreakdown(by === 'client' ? 'client' : 'session', range, by === 'provider', accountId);
  const words = RANGE_WORDS[range];
  const info = metricInfo(metric);
  const { title } = info;
  // A click pins a step, by when it starts, for the stretch and grouping it was made in: every
  // group in it is then listed beside it, sessions and clients read from the log for that step.
  const [pin, setPin] = useState<{ at: number; range: HistoryRange; by: GroupBy } | undefined>();
  const pinnedAt = pin?.range === range && pin.by === by ? pin.at : undefined;
  const listed = useBreakdownSpan(
    by === 'client' ? 'client' : 'session',
    pinnedAt === undefined || by === 'provider' ? undefined : { from: pinnedAt, to: pinnedAt + STEP_MS[range] },
    accountId
  );
  const chartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pinnedAt === undefined) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPin(undefined);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pinnedAt]);

  let grouped: GroupedSeries;
  let rows: LegendRow[];

  if (by === 'provider' && traffic) {
    ({ grouped, rows } = byProvider(traffic, range));
  } else if (breakdown.data?.available) {
    grouped = breakdownSeries(breakdown.data, by);
    rows = rowGroups(breakdown.data.rows, breakdown.data, grouped, by);
  } else {
    return (
      <p role={breakdown.isError ? 'alert' : 'status'} className="flex min-h-52 items-center text-caption text-muted">
        {breakdown.isPending ? 'Loading the breakdown…' : 'Could not load the breakdown.'}
      </p>
    );
  }

  // The pinned step: where it is across the chart, and every group in it.
  const stepMs = grouped.series.stepSeconds * 1000;
  const pinIndex = pinnedAt === undefined ? -1 : Math.round((pinnedAt - Date.parse(grouped.series.start)) / stepMs);
  const pinShown = pinIndex >= 0 && pinIndex < grouped.series.steps;
  let entries: MomentEntry[] | undefined;
  if (pinShown && by === 'provider') {
    entries = grouped.series.providers
      .map((entry, index) => ({
        group: grouped.groups[index]!,
        drawn: true,
        value: valueIn(
          {
            requests: entry.requests[pinIndex] ?? 0,
            inputTokens: entry.inputTokens[pinIndex] ?? 0,
            outputTokens: entry.outputTokens[pinIndex] ?? 0,
            cacheReadTokens: entry.cacheReadTokens[pinIndex] ?? 0,
            cacheWriteTokens: entry.cacheWriteTokens[pinIndex] ?? 0,
            costUsd: entry.costUsd[pinIndex] ?? 0,
          },
          metric
        ),
      }))
      .filter(entry => entry.value !== undefined && entry.value > 0);
  } else if (pinShown && breakdown.data && listed.data) {
    entries = rowGroups(listed.data.rows, breakdown.data, grouped, by)
      .map(({ group, counts, drawn }) => ({ group, drawn, value: valueIn(counts, metric) }))
      .filter(entry => entry.value !== undefined && (metric === 'cache' || entry.value > 0));
  }
  const hourly = stepMs >= 3_600_000;
  const pinTitle =
    pinnedAt === undefined
      ? ''
      : hourly
        ? `${formatDateTime(pinnedAt)} · the hour`
        : `${formatClock(pinnedAt)}–${formatClock(pinnedAt + stepMs)}`;

  // A pick holds only for the grouping it was made in.
  const alone = isolated?.by === by ? isolated.key : undefined;
  const shown = onlyGroup(grouped, alone);
  const measuredFrom = traffic?.measuredSince === undefined ? undefined : Date.parse(traffic.measuredSince);
  const estimated = by === 'provider' && measuredFrom !== undefined && measuredFrom > Date.parse(shown.series.start);

  return (
    <div className="flex flex-col gap-3">
      <div ref={chartRef}>
        <TrafficBars
          series={shown.series}
          groups={shown.groups}
          metric={metric}
          label={`${title} by ${words.step}, ${words.span}, by ${by}`}
          measuredSince={by === 'provider' ? traffic?.measuredSince : undefined}
          pinnedAt={pinShown ? pinnedAt : undefined}
          onPin={at => setPin(at === undefined ? undefined : { at, range, by })}
        />
      </div>
      {pinShown && (
        <Floating
          anchor={chartRef}
          across={(pinIndex + 1) / grouped.series.steps}
          top={() => chartRef.current?.querySelector('svg[role="img"]')?.getBoundingClientRect().top ?? 0}
        >
          <MomentList
            title={pinTitle}
            entries={entries}
            noun={NOUNS[by]}
            format={info.format}
            suffix=""
            adds={metric !== 'cache'}
            failed={listed.isError}
            onRelease={() => setPin(undefined)}
          />
        </Floating>
      )}
      {estimated && (
        <p className="text-micro text-muted">
          Measured since {formatDateTime(measuredFrom)}. Before that the broker only kept each burst of traffic as one
          entry, so a burst is drawn in the hour it ended.
        </p>
      )}
      {breakdown.isError && by !== 'provider' && (
        <p role="alert" className="text-caption text-warn">
          <span aria-hidden="true">▲ </span>
          Could not refresh the breakdown: this is the last that loaded.
        </p>
      )}
      <TrafficLegend
        rows={rows}
        noun={by === 'session' ? 'Session' : by === 'client' ? 'Client' : 'Provider'}
        isolated={alone}
        onIsolate={key => setIsolated(key === undefined ? undefined : { key, by })}
      />
    </div>
  );
}
