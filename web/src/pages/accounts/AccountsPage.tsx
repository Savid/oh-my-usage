import { useState, type JSX } from 'react';
import { Notice } from '@/components/Feedback/Notice';
import { Panel } from '@/components/Layout/Panel';
import { useConfig } from '@/hooks/useConfig';
import { useNow } from '@/hooks/useNow';
import { useTraffic } from '@/hooks/useTraffic';
import { monthlyCost, orderAccounts, viewAccount, type AccountOrder } from '@/lib/fleet';
import { gatewayPriority, type Priority } from '@/lib/priority';
import { primaryLimit } from '@/lib/accounts';
import type { PoolForecast } from '@/api';
import { headlinePools, poolLimits } from '@/lib/pools';
import { timelineSpan } from '@/lib/timeline';
import { AccountRow } from './components/AccountRow';
import { FleetBand } from './components/FleetBand';
import { OrderSwitch } from './components/OrderSwitch';
import { SourceAlerts } from './components/SourceAlerts';
import { TimelineAxis } from './components/TimelineAxis';
import { useAccounts } from './hooks/useAccounts';
import { useCharts } from './hooks/useCharts';
import { limitKey, poolKey, useForecasts } from './hooks/useForecasts';

/**
 * The whole fleet on one screen. A band under the product's mark with, for
 * each provider, how much of its main usage window is used in total and
 * whether it lasts, and with a broker the traffic through the gateway as it
 * happens; then every account on a lane of one shared timeline, its record
 * to now and the server's forecast after, in the order the gateway picks
 * them unless another order is picked.
 */
export function AccountsPage(): JSX.Element {
  const now = useNow();
  const config = useConfig();
  const accounts = useAccounts();
  const charts = useCharts(now);
  const traffic = useTraffic();
  const controls = config.data?.controls ?? false;
  const list = accounts.data;
  const [order, setOrder] = useState<AccountOrder>('priority');
  const pools = list ? headlinePools(poolLimits(list.accounts, now)) : [];
  // The server's forecasts; none over accounts that are stale, since they would be presented as current.
  const forecasts = useForecasts();
  const fresh = !accounts.isError;
  const poolForecasts = new Map<string, PoolForecast>();
  for (const pool of fresh ? pools : []) {
    const forecast = forecasts.pools.get(poolKey(pool.provider, pool.limitId));
    if (forecast) poolForecasts.set(pool.provider, forecast);
  }
  const views = list ? list.accounts.map(account => viewAccount(account, charts.trends, now)) : [];
  const priorities = list ? gatewayPriority(list.accounts, now) : new Map<string, Priority>();
  // One timeline for every lane: the history's week, now, and on to the furthest reset.
  const span = timelineSpan(
    charts.since,
    now,
    (list?.accounts ?? []).flatMap(account => {
      const resetsAt = primaryLimit(account.limits)?.resetsAt;
      return resetsAt ? [Date.parse(resetsAt)] : [];
    })
  );
  const [cursor, setCursor] = useState<number>();

  return (
    <section className="flex flex-col gap-2">
      <h1 className="sr-only">Accounts</h1>
      <FleetBand
        pools={pools}
        forecasts={poolForecasts}
        traffic={traffic.data}
        trafficStatus={traffic.isPending ? 'pending' : traffic.data ? 'success' : 'error'}
        monthlyUsd={list ? monthlyCost(list.accounts) : undefined}
        now={now}
      />

      {accounts.isPending ? (
        <p role="status" className="px-1 text-caption text-muted">
          Loading the accounts…
        </p>
      ) : !list ? (
        <Notice tone="danger" title="Could not reach oh-my-usage">
          The accounts show once it answers.
        </Notice>
      ) : (
        <>
          <SourceAlerts list={list} stale={accounts.isError} now={now} />
          {charts.failed && (
            <Notice title="Could not load the usage history">The rows show current levels only.</Notice>
          )}

          {list.accounts.length === 0 ? (
            <p className="px-1 text-caption text-muted">The gateway reports no accounts.</p>
          ) : (
            <Panel
              title="Accounts"
              label="Every account"
              count={views.length}
              aside={<OrderSwitch order={order} onOrder={setOrder} />}
            >
              <div className="flex border-b border-border">
                <p className="hidden items-center gap-3 px-4 text-micro text-muted lg:flex lg:w-96 lg:shrink-0 lg:border-r lg:border-border">
                  <span className="w-20 shrink-0 text-right tracking-caps uppercase">Used</span>
                  {/* The lanes' key: their marks, drawn as the lanes draw them. */}
                  <span aria-hidden="true" className="flex flex-wrap items-center gap-x-3 whitespace-nowrap">
                    <span className="flex items-center gap-1.5">
                      <svg viewBox="0 0 16 2" className="h-0.5 w-4 text-foreground">
                        <line x1="0" x2="16" y1="1" y2="1" strokeWidth="2" stroke="currentColor" />
                      </svg>
                      recorded
                    </span>
                    <span className="flex items-center gap-1.5">
                      <svg viewBox="0 0 16 2" className="h-0.5 w-4 text-foreground">
                        <line
                          x1="0"
                          x2="16"
                          y1="1"
                          y2="1"
                          strokeWidth="2"
                          strokeDasharray="4 3"
                          stroke="currentColor"
                        />
                      </svg>
                      forecast
                    </span>
                    <span>
                      <span className="text-foreground">↻</span> reset
                    </span>
                    <span>
                      <span className="text-danger">■</span> runs out
                    </span>
                  </span>
                </p>
                <div className="min-w-0 flex-1 px-4 lg:px-0">
                  <TimelineAxis span={span} now={now} cursor={cursor} />
                </div>
              </div>
              <div className="divide-y divide-border">
                {orderAccounts(views, order, priorities).map(view => (
                  <AccountRow
                    key={view.account.id}
                    account={view.account}
                    trends={charts.trends}
                    span={span}
                    now={now}
                    controls={controls}
                    forecast={
                      fresh
                        ? forecasts.limits.get(limitKey(view.account.id, primaryLimit(view.account.limits)?.id ?? ''))
                        : undefined
                    }
                    cursor={cursor}
                    onCursor={setCursor}
                    traffic={traffic.data?.hours}
                  />
                ))}
              </div>
            </Panel>
          )}
        </>
      )}
    </section>
  );
}
