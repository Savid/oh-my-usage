import type { JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { getThreadOptions } from '@/api/@tanstack/react-query.gen';
import { Notice } from '@/components/Feedback/Notice';
import { PageHeader } from '@/components/Layout/PageHeader';
import { Panel } from '@/components/Layout/Panel';
import { useNow } from '@/hooks/useNow';
import { formatAge, formatCount, formatDateTime, formatUsd } from '@/lib/format';
import { problemDetail } from '@/lib/problem';
import { threadLink, threadRestarts, threadSourceName } from '@/lib/threads';
import { zProblem } from '@/api/zod.gen';
import { ThreadRequests } from './components/ThreadRequests';
import type { ThreadPageProps } from './ThreadPage.types';

/** How often the thread is refetched: the daemon reads the gateway's log every few seconds. */
const REFRESH_MS = 15_000;

/** Whether a failed read was the daemon saying it has no such thread. */
function isMissing(error: unknown): boolean {
  const parsed = zProblem.safeParse(error);
  return parsed.success && parsed.data.status === 404;
}

/**
 * One conversation a client named, opening on a band as every page does:
 * which it is and where the client shows it, what it cost at API prices, and
 * whether it started over at the provider, which writes the whole history to
 * the cache again. Under it, its requests one by one, the restarts marked.
 */
export function ThreadPage({ source, threadId }: ThreadPageProps): JSX.Element {
  const now = useNow();
  const thread = useQuery({ ...getThreadOptions({ path: { source, threadId } }), refetchInterval: REFRESH_MS });
  const data = thread.data;
  const missing = !data && thread.isError && isMissing(thread.error);

  if (!data) {
    return (
      <section className="flex flex-col gap-2">
        <Panel hairline="strong">
          <div className="flex flex-col gap-3 px-4 pt-1.5 pb-4">
            <PageHeader title="Thread" />
            <p className="font-mono text-caption break-all">{threadId}</p>
            {thread.isPending ? (
              <p role="status" className="text-caption text-muted">
                Loading the thread…
              </p>
            ) : missing ? (
              <p className="text-caption text-muted">
                No request of this thread is stored: it may be older than the history kept.{' '}
                <Link to="/traffic" className="text-accent underline underline-offset-4">
                  See the threads on the Traffic page.
                </Link>
              </p>
            ) : null}
          </div>
        </Panel>
        {!thread.isPending && !missing && (
          <Notice tone="danger" title="Could not load the thread">
            {problemDetail(thread.error, 'oh-my-usage did not answer.')} It shows once it answers.
          </Notice>
        )}
      </section>
    );
  }

  const { summary, requests } = data;
  const restarts = threadRestarts(summary);
  const link = threadLink(summary);
  const partial = summary.counts.requests > requests.length;

  return (
    <section className="flex flex-col gap-2">
      <Panel hairline="strong">
        <div className="flex flex-col gap-3 px-4 pt-1.5 pb-4">
          <PageHeader title="Thread" />

          <div className="flex flex-col gap-1">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-mono text-body font-semibold break-all">{summary.threadId}</span>
              <span className="text-caption text-muted">{threadSourceName(summary.source)}</span>
              {link && (
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                  className="text-caption text-accent underline-offset-4 hover:underline"
                >
                  Open in {threadSourceName(summary.source)}
                </a>
              )}
            </p>
            <p className="text-caption text-muted">
              {summary.models.join(', ')} · {summary.app || 'unnamed'}
              {summary.hostname ? ` on ${summary.hostname}` : ''} · from {formatDateTime(Date.parse(summary.firstAt))},
              last {formatAge(summary.lastAt, now)} ago
            </p>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <p className="flex items-baseline gap-2">
              <span className="text-display font-semibold tabular-nums">{formatUsd(summary.counts.costUsd)}</span>
              <span className="text-caption text-muted">at API prices</span>
            </p>
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-caption">
              {[
                ['Requests', summary.counts.requests],
                ['Cache read', summary.counts.cacheReadTokens],
                ['Cache write', summary.counts.cacheWriteTokens],
                ['Output', summary.counts.outputTokens],
              ].map(([term, value]) => (
                <div key={term} className="flex items-baseline gap-1.5">
                  <dt className="text-muted">{term}</dt>
                  <dd className="font-semibold tabular-nums">{formatCount(value as number)}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Starting over is the one trouble a thread has: said in words, under its mark. */}
          {restarts > 0 ? (
            <p className="text-caption text-warn">
              <span aria-hidden="true">▲ </span>
              Started over {restarts === 1 ? 'once' : `${restarts} times`} after it began, writing its whole history to
              the cache each time.
            </p>
          ) : (
            <p className="text-caption text-muted">Went on from its first request without starting over.</p>
          )}
        </div>
      </Panel>

      {thread.isError && <Notice title="Lost contact with oh-my-usage">Showing the last of the thread it sent.</Notice>}

      <Panel
        title="Requests"
        count={requests.length}
        aside={
          partial ? `newest ${formatCount(requests.length)} of ${formatCount(summary.counts.requests)}` : undefined
        }
      >
        <div className="px-4 py-3">
          <ThreadRequests requests={requests} fromStart={!partial} />
        </div>
      </Panel>
    </section>
  );
}
