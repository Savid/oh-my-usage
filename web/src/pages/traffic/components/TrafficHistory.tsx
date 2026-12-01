import { useState, type JSX } from 'react';
import type { Traffic } from '@/api';
import { TrafficBars } from '@/components/Data/TrafficBars';
import { useBreakdown } from '@/hooks/useBreakdown';
import {
  breakdownSeries,
  chartGroup,
  lastSteps,
  onlyGroup,
  providerSeries,
  type GroupBy,
  type GroupedSeries,
} from '@/lib/breakdown';
import { formatDateTime } from '@/lib/format';
import { metricInfo } from '@/lib/metrics';
import { providerTone } from '@/lib/providerTones';
import { providerName } from '@/lib/accounts';
import { TrafficLegend } from './TrafficLegend';
import type { LegendRow } from './TrafficLegend.types';
import type { HistoryRange, TrafficHistoryProps } from './TrafficHistory.types';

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
export function TrafficHistory({ traffic, by, metric, range }: TrafficHistoryProps): JSX.Element {
  const [isolated, setIsolated] = useState<{ key: string; by: GroupBy } | undefined>();
  const breakdown = useBreakdown(by === 'client' ? 'client' : 'session', range, by === 'provider');
  const words = RANGE_WORDS[range];
  const { title } = metricInfo(metric);

  let grouped: GroupedSeries;
  let rows: LegendRow[];

  if (by === 'provider') {
    ({ grouped, rows } = byProvider(traffic, range));
  } else if (breakdown.data?.available) {
    grouped = breakdownSeries(breakdown.data, by);
    // A row is drawn on its own when it is one of the groups the chart names.
    // Other has no key of its own, like the requests that named no session, so it never matches a row.
    const drawnKeys = breakdown.data.groups.map(group => (group.other ? undefined : JSON.stringify(group.key)));
    rows = breakdown.data.rows.map(row => {
      const index = drawnKeys.indexOf(JSON.stringify(row.key));
      return {
        group: index === -1 ? { ...chartGroup(row.key, by, 0), key: JSON.stringify(row.key) } : grouped.groups[index]!,
        counts: row.counts,
        drawn: index !== -1,
      };
    });
  } else {
    return (
      <p role={breakdown.isError ? 'alert' : 'status'} className="flex min-h-52 items-center text-caption text-muted">
        {breakdown.isPending ? 'Loading the breakdown…' : 'Could not load the breakdown.'}
      </p>
    );
  }

  // A pick holds only for the grouping it was made in.
  const alone = isolated?.by === by ? isolated.key : undefined;
  const shown = onlyGroup(grouped, alone);
  const measuredFrom = traffic.measuredSince === undefined ? undefined : Date.parse(traffic.measuredSince);
  const estimated = by === 'provider' && measuredFrom !== undefined && measuredFrom > Date.parse(shown.series.start);

  return (
    <div className="flex flex-col gap-3">
      <TrafficBars
        series={shown.series}
        groups={shown.groups}
        metric={metric}
        label={`${title} by ${words.step}, ${words.span}, by ${by}`}
        measuredSince={by === 'provider' ? traffic.measuredSince : undefined}
      />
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
