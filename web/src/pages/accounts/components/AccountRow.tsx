import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import type { Account } from '@/api';
import { StatusBadge } from '@/components/Feedback/StatusBadge';
import type { StatusTone } from '@/components/Feedback/StatusBadge/StatusBadge.types';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import { ResetIcon } from '@/components/Data/ResetIcon';
import {
  accountTitle,
  limitSeverity,
  limitTag,
  primaryLimit,
  resetKind,
  resetOutlook,
  type LimitSeverity,
} from '@/lib/accounts';
import { viewAccount } from '@/lib/fleet';
import { formatDateTime, formatPace, formatPercent, formatPrice, formatShort } from '@/lib/format';
import { planLine, planOnTrack } from '@/lib/resetPlan';
import { usePause } from '@/pages/accounts/hooks/usePause';
import type { AccountRowProps } from './AccountRow.types';
import { UsageLane } from './UsageLane';

/** Usage older than this is called out: the provider has not answered for a while. */
const STALE_MS = 15 * 60_000;

const figureClasses: Record<LimitSeverity, string> = {
  normal: 'text-foreground',
  warn: 'text-warn',
  danger: 'text-danger',
};

// A mark and a word go with the colour, so the state never rests on colour alone.
const severityMarks: Record<LimitSeverity, { mark: string; word: string } | undefined> = {
  normal: undefined,
  warn: { mark: '▲', word: ', near its limit' },
  danger: { mark: '■', word: ', spent' },
};

/** The account's state in a word: paused wins, then omp's own block. */
function state(account: Account, now: number): { tone: StatusTone; label: string } {
  if (account.paused) return { tone: 'warn', label: 'paused' };
  if (account.blockedUntil && Date.parse(account.blockedUntil) > now) {
    return { tone: 'danger', label: `blocked ${formatShort(Date.parse(account.blockedUntil) - now)}` };
  }
  return { tone: 'ok', label: 'active' };
}

/**
 * The saved resets in a sentence, for the second look: how many are held and
 * usable, and which lapses first and when: "2 saved resets, 1 usable now;
 * full reset expires 25 Dec, 07:59, in 1d 8h". One about to lapse is drawn on the
 * lane instead, where its deadline falls.
 */
function savedResets(account: Account, now: number): string | undefined {
  const resets = account.resets;
  if (!resets || resets.available === 0) return undefined;

  const outlook = resetOutlook(account, now, planOnTrack(account, now));
  if (outlook.lapsingAt !== undefined) return undefined;
  const held = `${resets.available} saved ${resets.available === 1 ? 'reset' : 'resets'}`;
  const usable = resets.usable === undefined ? '' : `, ${resets.usable} usable now`;
  const lapses =
    outlook.nextAt === undefined || outlook.next === undefined
      ? ''
      : `; ${resetKind(outlook.next)} expires ${formatDateTime(outlook.nextAt)}, in ${formatShort(outlook.nextAt - now)}`;
  return `${held}${usable}${lapses}`;
}

/** Who the account is beyond its name: organisation, plan and price. */
function about(account: Account): string {
  const parts: string[] = [];
  // A personal organisation is named after its owner's email, which the row already shows.
  if (account.orgName && !(account.email && account.orgName.startsWith(account.email))) parts.push(account.orgName);
  // A plan named after the provider says nothing the name does not.
  if (account.plan && !accountTitle(account).includes(account.plan)) parts.push(account.plan);
  if (account.kind === 'api_key' && account.email) parts.push('API key');
  if (account.monthlyUsd !== undefined) parts.push(`${formatPrice(account.monthlyUsd)}/mo`);
  return parts.join(' · ');
}

/** How old the usage is, when it is old; undefined while it is current. */
function staleness(account: Account, now: number): string | undefined {
  if (!account.fetchedAt || now - Date.parse(account.fetchedAt) <= STALE_MS) return undefined;
  return `usage ${formatShort(now - Date.parse(account.fetchedAt))} old`;
}

/**
 * Pauses the account or resumes it: a small round button at the end of the
 * row's gutter. With a mouse it shows when the row is pointed at; a paused
 * account keeps it, lit, as a way back. It shows the change it makes: two
 * bars to pause, a triangle to resume.
 */
function PauseButton({
  paused,
  pending,
  onToggle,
}: {
  paused: boolean;
  pending: boolean;
  onToggle: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={paused ? 'Resume' : 'Pause'}
      title={paused ? 'Resume: let omp send it traffic' : "Pause: move omp's traffic off it"}
      disabled={pending}
      onClick={onToggle}
      className={clsx(
        'grid size-7 place-items-center rounded-full border bg-surface transition duration-150 disabled:cursor-wait motion-reduce:transition-none',
        paused
          ? 'border-warn text-warn hover:bg-raised'
          : 'border-border text-muted hover:border-border-strong hover:text-foreground focus-visible:scale-100 focus-visible:opacity-100 pointer-fine:scale-75 pointer-fine:opacity-0 pointer-fine:group-hover:scale-100 pointer-fine:group-hover:opacity-100'
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 fill-current">
        {paused ? (
          <path d="M3.5 1.75v8.5L10.5 6z" />
        ) : (
          <>
            <rect x="2.5" y="1.5" width="2.5" height="9" rx="0.75" />
            <rect x="7" y="1.5" width="2.5" height="9" rx="0.75" />
          </>
        )}
      </svg>
    </button>
  );
}

/**
 * One account as a band across the page, in two parts. A narrow gutter on
 * the left says only what its lane cannot: the big figure for its main usage
 * window (the one that resets last), who it is, whether it is paused or
 * blocked, how old its usage is when old, and with a broker a small button to
 * pause or resume it. Where the gateway picks it is the list's own order. Everything else is on its lane
 * on the timeline every row shares (`UsageLane`): what it used, when its
 * windows reset, its other windows, and where it is heading. On a narrow
 * screen the lane runs under the gutter, the whole row wide.
 */
export function AccountRow({
  account,
  trends,
  span,
  now,
  controls,
  forecast,
  cursor,
  onCursor,
  pinned,
  onPin,
  traffic,
}: AccountRowProps): JSX.Element {
  const pause = usePause(account);
  const headingId = `account-${account.id}`;
  const { paused } = pause;
  const { tone: stateTone, label } = state({ ...account, paused }, now);
  const old = staleness(account, now);

  const primary = primaryLimit(account.limits);
  const used = primary?.usedFraction;
  const severity = primary ? limitSeverity(primary) : 'normal';
  const marked = severityMarks[severity];
  const pausable = controls && account.pausable;
  const view = viewAccount(account, trends, now);
  // An email reads in two: who on the first line, where on the second, so neither is cut short.
  const title = accountTitle(account);
  const at = account.email ? title.indexOf('@') : -1;
  const [who, where] = at > 0 ? [title.slice(0, at), title.slice(at)] : [title, undefined];
  // When the main window resets, and any other that is spent now: the one that holds the account back.
  // A blocked account's state already says when it is let go, so it names no reset.
  const blocked = !paused && account.blockedUntil !== undefined && Date.parse(account.blockedUntil) > now;
  const resetIn = (limit: (typeof account.limits)[number]): number | undefined => {
    const time = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt);
    return time !== undefined && time > now ? time - now : undefined;
  };
  // What the gateway plans for its saved reset; one that opens on the window's own reset says that here.
  const plan = planLine({ ...account, paused }, now);
  const resets = (
    blocked
      ? []
      : [
          ...(primary && primary.id !== plan?.resetOf
            ? [{ limit: primary, hit: (primary.usedFraction ?? 0) >= 1 }]
            : []),
          ...account.limits
            .filter(limit => limit !== primary && (limit.usedFraction ?? 0) >= 1)
            .map(limit => ({ limit, hit: true })),
        ]
  ).flatMap(({ limit, hit }) => {
    const left = resetIn(limit);
    return left === undefined ? [] : [{ key: limit.id, tag: limitTag(limit), left, hit }];
  });
  // The second look, on hover over the name: who it is beyond its name, its saved resets and its pace.
  const details = [
    about(account),
    savedResets({ ...account, paused }, now),
    view.burn !== undefined && view.burn > 0 ? `+${formatPace(view.burn)}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  // Whether the lane has a record to draw for the main window, or only where it stands now.
  const history =
    primary && used !== undefined
      ? (trends
          .find(trend => trend.accountId === account.id && trend.limitId === primary.id)
          ?.points.some(point => Date.parse(point.at) >= span.start && Date.parse(point.at) <= now) ?? false)
      : undefined;

  return (
    <article
      aria-labelledby={headingId}
      data-severity={severity}
      data-chart={history === undefined ? 'none' : history ? 'history' : 'level'}
      className="group relative flex flex-col lg:flex-row"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-1 lg:w-96 lg:shrink-0 lg:border-r lg:border-border lg:py-3">
        <p
          className={clsx(
            'flex w-16 shrink-0 items-baseline justify-end text-heading font-semibold tabular-nums lg:w-20 lg:text-display',
            primary && used !== undefined ? figureClasses[severity] : 'text-muted'
          )}
        >
          {primary && used !== undefined ? (
            <>
              {marked && (
                <span aria-hidden="true" className="mr-1 text-body">
                  {marked.mark}
                </span>
              )}
              {formatPercent(used)}
              <span className="sr-only"> used{marked?.word}</span>
            </>
          ) : (
            <>
              <span aria-hidden="true">–</span>
              <span className="sr-only">no usage reported</span>
            </>
          )}
        </p>

        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2 text-muted">
            <ProviderIcon provider={account.provider} size="md" />
            <h3 id={headingId} className="min-w-0 text-title text-foreground">
              <Link
                to="/accounts/$accountId"
                params={{ accountId: account.id }}
                title={details || undefined}
                className="flex min-w-0 flex-col underline-offset-4 hover:underline"
              >
                {/* Drawn in two, heard whole: stacked, the parts would be read with a space between. */}
                <span aria-hidden="true" className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{who}</span>
                  {where && <span className="truncate text-caption text-muted">{where}</span>}
                </span>
                <span className="sr-only">{title}</span>
              </Link>
            </h3>
          </div>
          {/* Under the name, what the lane cannot draw: a state other than taking work, when the main window
              resets and any spent window with it, and old usage. */}
          {(stateTone !== 'ok' || old || resets.length > 0) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-7 text-caption text-muted">
              {stateTone !== 'ok' && (
                <span className="shrink-0">
                  <StatusBadge tone={stateTone}>{label}</StatusBadge>
                </span>
              )}
              {resets.map(reset => (
                <span
                  key={reset.key}
                  data-testid="row-reset"
                  className={clsx(
                    'flex shrink-0 items-center gap-1 text-micro tabular-nums',
                    reset.hit && 'font-semibold text-danger'
                  )}
                >
                  {reset.tag}
                  <ResetIcon />
                  <span className="sr-only">resets in</span>
                  {formatShort(reset.left)}
                </span>
              ))}
              {old && <span className="truncate">{old}</span>}
            </div>
          )}
        </div>

        {pausable && (
          <div className="flex shrink-0">
            <PauseButton paused={paused} pending={pause.pending} onToggle={pause.toggle} />
          </div>
        )}

        {plan && (
          // Its own line, as wide as the gutter lets it be, under the name.
          <p data-testid="row-plan" className="basis-full pl-26 text-micro text-muted lg:pl-30">
            {plan.text}
            {plan.old !== undefined && <span className="text-warn"> · plan {formatShort(plan.old)} old</span>}
          </p>
        )}

        {pause.error && (
          // A line of its own under the name.
          <p role="alert" className="basis-full text-caption text-danger">
            {pause.error}
          </p>
        )}
      </div>

      <div className="flex min-w-0 flex-1 px-4 pb-2 lg:p-0">
        <UsageLane
          account={account}
          trends={trends}
          span={span}
          now={now}
          paused={paused}
          forecast={forecast}
          cursor={cursor}
          onCursor={onCursor}
          pinned={pinned}
          onPin={onPin}
          traffic={traffic}
        />
      </div>
    </article>
  );
}
