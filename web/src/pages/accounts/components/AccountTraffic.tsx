import { useState, type JSX } from 'react';
import { ChipSwitch } from '@/components/Data/ChipSwitch';
import { Panel } from '@/components/Layout/Panel';
import { GROUP_BYS, type GroupBy } from '@/lib/breakdown';
import { TrafficHistory } from '@/pages/traffic/components/TrafficHistory';
import type { HistoryRange } from '@/pages/traffic/components/TrafficHistory.types';
import { TrafficSessions } from '@/pages/traffic/components/TrafficSessions';
import { useSessions } from '@/pages/traffic/hooks/useSessions';
import type { AccountTrafficProps } from './AccountTraffic.types';

const RANGES: readonly { id: HistoryRange; name: string }[] = [
  { id: 'hour', name: 'Hour' },
  { id: 'day', name: 'Day' },
  { id: 'week', name: 'Week' },
];

/** An account's traffic is by session or by client: the provider is the account's own. */
const GROUPINGS = GROUP_BYS.filter(entry => entry.id !== 'provider');

/**
 * What an account answered, read from the gateway's request log by the
 * credential it logged: its traffic over the hour, day or week as bars of
 * what it was worth at API prices, by session or client, with the legend as
 * a table and a bar to pin; then the sessions it served over the last week,
 * each counting only this account's requests. A gateway that keeps no log
 * says so, once.
 */
export function AccountTraffic({ accountId, now }: AccountTrafficProps): JSX.Element {
  const sessions = useSessions(accountId);
  const [by, setBy] = useState<GroupBy>('session');
  const [range, setRange] = useState<HistoryRange>('day');

  if (sessions.data?.available === false) {
    return (
      <Panel title="Traffic" label="Traffic">
        <p className="px-4 py-3 text-caption text-muted">
          Traffic by account is read from the gateway&apos;s request log, and this gateway keeps none. An omp gateway
          with the omp-patches series serves one.
        </p>
      </Panel>
    );
  }

  return (
    <>
      <Panel
        title="Traffic"
        label="Traffic"
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <ChipSwitch label="Break the traffic down by" options={GROUPINGS} value={by} onChange={setBy} />
            <ChipSwitch label="Stretch of time" options={RANGES} value={range} onChange={setRange} />
          </span>
        }
      >
        <div className="px-4 py-3">
          <TrafficHistory by={by} metric="cost" range={range} accountId={accountId} />
        </div>
      </Panel>
      <Panel
        title="Sessions"
        count={sessions.data?.available ? sessions.data.sessions.length : undefined}
        aside="answered by this account, last 7 days"
        label="Sessions answered by this account"
      >
        <div className="px-4 py-3">
          <TrafficSessions list={sessions.data} pending={sessions.isPending} failed={sessions.isError} now={now} />
        </div>
      </Panel>
    </>
  );
}
