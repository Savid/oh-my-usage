import { useState, type JSX } from 'react';
import { ChipSwitch } from '@/components/Data/ChipSwitch';
import { LiveTraffic } from '@/components/Data/LiveTraffic';
import { Notice } from '@/components/Feedback/Notice';
import { PageHeader } from '@/components/Layout/PageHeader';
import { Panel } from '@/components/Layout/Panel';
import { useNow } from '@/hooks/useNow';
import { useTraffic } from '@/hooks/useTraffic';
import type { GroupBy } from '@/lib/breakdown';
import type { Metric } from '@/lib/metrics';
import { TrafficHistory } from './components/TrafficHistory';
import type { HistoryRange } from './components/TrafficHistory.types';
import { TrafficSessions } from './components/TrafficSessions';
import { TrafficTotals } from './components/TrafficTotals';
import { useSessions } from './hooks/useSessions';
import type { TrafficPageProps } from './TrafficPage.types';

/** How many sessions the daemon lists at most. */
const SESSION_LIST_LIMIT = 200;

const RANGES: readonly { id: HistoryRange; name: string }[] = [
  { id: 'hour', name: 'Hour' },
  { id: 'day', name: 'Day' },
  { id: 'week', name: 'Week' },
];

/**
 * What is passing through the gateway, read to see where the work goes. It
 * opens on a band, as the homepage does: under the mark, the traffic as it
 * happens, large, with the switches for what every chart shows (tokens out or
 * in, the share cached, the cost, requests) and what it is broken down by
 * (session, client or provider). Then the last hour, day and week on one line
 * each; the history over the hour, day or week, broken down the same way,
 * with its legend as a table to pick a group from; and the sessions, to find
 * the costly, the large and those that miss the cache.
 */
export function TrafficPage({ metric: chosen, onMetric, by: chosenBy, onBy }: TrafficPageProps): JSX.Element {
  const now = useNow();
  const traffic = useTraffic();
  const sessions = useSessions();
  const [ownMetric, setOwnMetric] = useState<Metric>('output');
  const metric = chosen ?? ownMetric;
  const setMetric = onMetric ?? setOwnMetric;
  const [ownBy, setOwnBy] = useState<GroupBy>('session');
  const setBy = onBy ?? setOwnBy;
  const [range, setRange] = useState<HistoryRange>('hour');
  const data = traffic.data;

  // Sessions and clients come from the gateway's log; without it, everything is by provider.
  const logged = sessions.data?.available === true;
  const by: GroupBy = logged ? (chosenBy ?? ownBy) : 'provider';

  // Sessions are read from the gateway, not the broker: they show with or without one.
  const sessionsPanel = (
    <Panel
      title="Sessions"
      count={sessions.data?.available ? sessions.data.sessions.length : undefined}
      aside={
        sessions.data && sessions.data.sessions.length >= SESSION_LIST_LIMIT
          ? 'most recent 200, last 7 days'
          : 'last 7 days'
      }
      label="Sessions, last 7 days"
    >
      <div className="px-4 py-3">
        <TrafficSessions list={sessions.data} pending={sessions.isPending} failed={sessions.isError} now={now} />
      </div>
    </Panel>
  );

  if (traffic.isPending || !data || !data.available) {
    return (
      <section className="flex flex-col gap-2">
        <Panel hairline="strong">
          <div className="flex flex-col gap-3 px-4 pt-1.5 pb-4">
            <PageHeader title="Traffic" />
            {traffic.isPending ? (
              <p role="status" className="text-caption text-muted">
                Loading the traffic…
              </p>
            ) : (
              data && (
                <p className="text-caption text-muted">
                  Traffic is read from the omp auth broker, and none is configured. Start oh-my-usage with a broker URL
                  and token to see it.
                </p>
              )
            )}
          </div>
        </Panel>
        {!traffic.isPending && !data && (
          <Notice tone="danger" title="Could not reach oh-my-usage">
            The traffic shows once it answers.
          </Notice>
        )}
        {!traffic.isPending && sessionsPanel}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-2">
      <Panel hairline="strong">
        <div className="px-4 pt-1.5">
          <PageHeader title="Traffic" />
        </div>
        {/* The live panel says itself when the broker is down. */}
        <LiveTraffic
          traffic={data}
          now={now}
          variant="page"
          metric={metric}
          onMetric={setMetric}
          by={by}
          onBy={setBy}
        />
      </Panel>

      {traffic.isError && <Notice title="Lost contact with oh-my-usage">Showing the last traffic it sent.</Notice>}

      <Panel title="Totals" label="Totals">
        <TrafficTotals windows={data.windows} />
      </Panel>

      <Panel
        title="History"
        aside={<ChipSwitch label="Stretch of time" options={RANGES} value={range} onChange={setRange} />}
        label="History"
      >
        <div className="px-4 py-3">
          <TrafficHistory traffic={data} by={by} metric={metric} range={range} />
        </div>
      </Panel>

      {sessionsPanel}
    </section>
  );
}
