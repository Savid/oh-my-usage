import { useState, type JSX } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { getSessionOptions } from '@/api/@tanstack/react-query.gen';
import { zProblem } from '@/api/zod.gen';
import { ChipSwitch } from '@/components/Data/ChipSwitch';
import { Notice } from '@/components/Feedback/Notice';
import { PageHeader } from '@/components/Layout/PageHeader';
import { Panel } from '@/components/Layout/Panel';
import { useNow } from '@/hooks/useNow';
import { formatCount, formatUsd } from '@/lib/format';
import { problemDetail } from '@/lib/problem';
import { isCacheMiss } from '@/lib/sessions';
import { SessionCache } from './components/SessionCache';
import { SessionChart } from './components/SessionChart';
import type { SessionChartMetric } from './components/SessionChart.types';
import { SessionMisses } from './components/SessionMisses';
import { SessionOverview } from './components/SessionOverview';
import { SessionRequests } from './components/SessionRequests';
import type { SessionPageProps } from './SessionPage.types';

/** How often the session is refetched: the daemon reads the gateway's log every few seconds. */
const REFRESH_MS = 15_000;

type RequestFilter = 'all' | 'misses';

/** How many requests the table lists until all are asked for, the newest first. */
const LISTED = 30;

/** Whether a failed read was the daemon saying it has no such session. */
function isMissing(error: unknown): boolean {
  const parsed = zProblem.safeParse(error);
  return parsed.success && parsed.data.status === 404;
}

/**
 * Whether to ask again after a failed read: never when the daemon said it has
 * no such session, since it will not by asking again at once; otherwise as
 * the query client does.
 */
function retryUnlessMissing(client: QueryClient): (failures: number, error: unknown) => boolean {
  const fallback = client.getDefaultOptions().queries?.retry ?? 3;
  return (failures, error) => {
    if (isMissing(error)) return false;
    if (typeof fallback === 'function') return fallback(failures, error as Error);
    return typeof fallback === 'number' ? failures < fallback : fallback;
  };
}

const CHART_LABELS: Record<SessionChartMetric, string> = {
  context: 'Context of each request, by cache read, uncached and cache write',
  cost: 'Cost of each request at API prices',
  spent: 'Cost so far at API prices',
};

/**
 * One conversation a client named, read to find what it cost and where its
 * cache missed. It opens on a band as every page does: on the left which
 * session it is, a way to open it in its client, what it cost and how large it
 * grew; on the right its requests drawn one bar each, by context (read from
 * the cache, uncached, written to it), by cost, or the cost so far, so a
 * restart or a miss stands out of the run. Under the band, where its context
 * went and the largest misses side by side, then every request.
 */
export function SessionPage({ source, sessionId }: SessionPageProps): JSX.Element {
  const now = useNow();
  const client = useQueryClient();
  const [metric, setMetric] = useState<SessionChartMetric>('context');
  const [filter, setFilter] = useState<RequestFilter>('all');
  const [expanded, setExpanded] = useState(false);
  const session = useQuery({
    ...getSessionOptions({ path: { source, sessionId } }),
    refetchInterval: REFRESH_MS,
    retry: retryUnlessMissing(client),
  });
  const data = session.data;
  const missing = !data && session.isError && isMissing(session.error);

  if (!data) {
    return (
      <section className="flex flex-col gap-2">
        <Panel hairline="strong">
          <div className="flex flex-col gap-3 px-4 pt-1.5 pb-4">
            <PageHeader title="Session" />
            <p className="font-mono text-caption break-all">{sessionId}</p>
            {session.isPending ? (
              <p role="status" className="text-caption text-muted">
                Loading the session…
              </p>
            ) : missing ? (
              <p className="text-caption text-muted">
                No request of this session is stored: it may be older than the history kept.{' '}
                <Link to="/traffic" className="text-accent underline underline-offset-4">
                  See the sessions on the Traffic page.
                </Link>
              </p>
            ) : null}
          </div>
        </Panel>
        {!session.isPending && !missing && (
          <Notice tone="danger" title="Could not load the session">
            {problemDetail(session.error, 'oh-my-usage did not answer.')} It shows once it answers.
          </Notice>
        )}
      </section>
    );
  }

  const { summary, requests } = data;
  const partial = summary.counts.requests > requests.length;
  const misses = requests.filter(isCacheMiss);
  const shown = (filter === 'misses' ? misses : requests).toReversed();
  const listed = expanded ? shown : shown.slice(0, LISTED);
  const anthropic = requests.length > 0 && requests.every(request => request.provider === 'anthropic');
  const listedCost = requests.reduce((total, request) => total + request.usage.costUsd, 0);
  const latest = requests[requests.length - 1];

  return (
    <section className="flex flex-col gap-2">
      <Panel hairline="strong">
        <div className="flex flex-col lg:flex-row">
          <div className="flex flex-col gap-3 border-b border-border px-4 pt-1.5 pb-4 lg:w-120 lg:shrink-0 lg:border-r lg:border-b-0">
            <PageHeader title="Session" />
            <SessionOverview summary={summary} now={now} />
          </div>

          <section aria-labelledby="usage-heading" className="flex min-w-0 flex-1 flex-col gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="usage-heading" className="text-body font-semibold tracking-caps uppercase">
                Usage · per request
              </h2>
              <ChipSwitch
                label="Draw each request's"
                value={metric}
                onChange={setMetric}
                options={[
                  { id: 'context', name: 'Context', figure: formatCount(summary.peakContextTokens) },
                  { id: 'cost', name: 'Cost', figure: latest ? formatUsd(latest.usage.costUsd) : undefined },
                  { id: 'spent', name: 'Spent', figure: formatUsd(listedCost) },
                ]}
              />
            </div>
            <SessionChart requests={requests} metric={metric} label={CHART_LABELS[metric]} />
            {partial && (
              <p className="text-micro text-muted">
                The newest {formatCount(requests.length)} of {formatCount(summary.counts.requests)} requests; the
                figures on the left count them all.
              </p>
            )}
          </section>
        </div>
      </Panel>

      {session.isError && (
        <Notice title="Lost contact with oh-my-usage">Showing the last of the session it sent.</Notice>
      )}

      <div className="grid items-start gap-2 lg:grid-cols-2">
        <Panel title="Cache" aside="every stored request">
          <div className="px-4 py-3">
            <SessionCache counts={summary.counts} anthropic={anthropic} />
          </div>
        </Panel>
        <Panel title="Biggest misses" count={misses.length} aside="largest write first">
          <div className="px-4 py-2">
            <SessionMisses requests={requests} />
          </div>
        </Panel>
      </div>

      <Panel
        title="Requests"
        count={shown.length}
        label="Requests, newest first"
        aside={
          <ChipSwitch
            label="Show requests"
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'all', name: 'All', figure: formatCount(requests.length) },
              { id: 'misses', name: 'Misses', figure: formatCount(misses.length) },
            ]}
          />
        }
      >
        <div className="px-4 py-3">
          {filter === 'misses' && misses.length === 0 ? (
            <p className="text-caption text-muted">No request missed the cache.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <SessionRequests requests={listed} />
              {shown.length > LISTED && (
                <button
                  type="button"
                  onClick={() => setExpanded(!expanded)}
                  className="self-start text-caption text-accent underline-offset-4 hover:underline"
                >
                  {expanded ? `Show the newest ${LISTED}` : `Show all ${formatCount(shown.length)}`}
                </button>
              )}
            </div>
          )}
        </div>
      </Panel>
    </section>
  );
}
