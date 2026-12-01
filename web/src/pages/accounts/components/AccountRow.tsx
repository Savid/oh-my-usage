import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import type { Account, Limit } from '@/api';
import { StatusBadge } from '@/components/Feedback/StatusBadge';
import type { StatusTone } from '@/components/Feedback/StatusBadge/StatusBadge.types';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import {
  accountTitle,
  limitSeverity,
  limitTag,
  primaryLimit,
  resetOutlook,
  shortLimitLabel,
  type LimitSeverity,
} from '@/lib/accounts';
import { viewAccount } from '@/lib/fleet';
import { formatPace, formatPercent, formatPrice, formatShort } from '@/lib/format';
import { usePause } from '@/pages/accounts/hooks/usePause';
import type { AccountRowProps } from './AccountRow.types';
import { PriorityPill } from './PriorityPill';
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

/** A wait for a chip: whole days once it is two or more, which is close enough at a glance. */
function roughly(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  return days >= 2 ? `${days}d` : formatShort(ms);
}

/** The saved resets as a chip: short on the row, the whole sentence on hover and to a screen reader. */
interface ResetsChip {
  short: string;
  full: string;
  /** One must be spent before its window resets, or be lost. */
  lapsing: boolean;
}

/**
 * The saved resets in a chip: how many can be spent of how many are held, and
 * when the first that can be spent lapses (`↻ 1/3 · 109d`). One that has to be
 * spent before its window resets, or be lost, is trouble: `▲ spend 1 in 12h`.
 */
function savedResets(account: Account, now: number): ResetsChip | undefined {
  const resets = account.resets;
  if (!resets || resets.available === 0) return undefined;

  const held = `${resets.available} saved ${resets.available === 1 ? 'reset' : 'resets'}`;
  const usable = resets.usable === undefined ? '' : `, ${resets.usable} usable now`;
  const outlook = resetOutlook(account, now);
  if (outlook.lapsingAt !== undefined) {
    const within = formatShort(outlook.lapsingAt - now);
    return {
      short: `spend ${outlook.lapsing} in ${roughly(outlook.lapsingAt - now)}`,
      full: `${held}${usable}: spend ${outlook.lapsing === 1 ? 'one' : outlook.lapsing} within ${within}, before its window resets, or lose it`,
      lapsing: true,
    };
  }

  const count = resets.usable === undefined ? `${resets.available}` : `${resets.usable}/${resets.available}`;
  const lapses = outlook.nextAt === undefined ? undefined : formatShort(outlook.nextAt - now);
  return {
    short: outlook.nextAt === undefined ? count : `${count} · ${roughly(outlook.nextAt - now)}`,
    full: `${held}${usable}${lapses === undefined ? '' : `; the first lapses in ${lapses}`}`,
    lapsing: false,
  };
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

function resetIn(limit: Limit, now: number): string | undefined {
  return limit.resetsAt ? formatShort(Date.parse(limit.resetsAt) - now) : undefined;
}

/** Another of the account's windows, ready to draw and to say. */
interface OtherWindow {
  limit: Limit;
  /** Its name in a few letters; the length is left off when the main window's is the same. */
  tag: string;
  share?: number;
  severity: LimitSeverity;
  /** When it resets, when that is not when the main window does. */
  reset?: string;
  /** What a screen reader hears. */
  said: string;
}

/** The share, marked when it is in trouble, in the colour of its state. */
function WindowShare({ window: other }: { window: OtherWindow }): JSX.Element {
  const mark = severityMarks[other.severity]?.mark;
  return (
    <span
      className={clsx(
        'font-semibold tabular-nums',
        other.share === undefined ? 'text-muted' : figureClasses[other.severity]
      )}
    >
      {mark && <span>{mark} </span>}
      {other.share === undefined ? '–' : formatPercent(other.share)}
    </span>
  );
}

/** A window with nothing used, or nothing reported, says nothing worth showing; it is still heard. */
function quiet(other: OtherWindow): boolean {
  return other.share === undefined || other.share === 0;
}

/**
 * Another of the account's windows on the line under the name, after a dot:
 * its tag and its share, marked when in trouble. When it resets is heard, and
 * on the account's page.
 */
function WindowLine({ window: other }: { window: OtherWindow }): JSX.Element {
  return (
    <li className={clsx('inline whitespace-nowrap', quiet(other) && 'sr-only')}>
      <span className="sr-only">{other.said}</span>
      <span aria-hidden="true">
        {' · '}
        {other.tag} <WindowShare window={other} />
      </span>
    </li>
  );
}

/**
 * Pauses the account or resumes it: a small round button at the end of the
 * row's gutter, beside the name. With a mouse it shows when the row is
 * pointed at; a paused account keeps it, lit, as a way back. It shows the change
 * it makes: two bars to pause, a triangle to resume.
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
 * One account as a band across the page, in two parts. In the gutter on the
 * left: the big figure for its main usage window (the one that resets last),
 * who it is, when that window resets and its other windows in words, and
 * with a broker a small button to pause or resume it. Then its lane on the
 * timeline every row shares (`UsageLane`): what it used, now, and where it
 * is heading. On a narrow screen the lane runs under the gutter, the whole
 * row wide. Its state shows only when it is not taking work.
 */
export function AccountRow({
  account,
  trends,
  span,
  now,
  controls,
  priority,
  cursor,
  onCursor,
  traffic,
}: AccountRowProps): JSX.Element {
  const pause = usePause(account);
  const headingId = `account-${account.id}`;
  const { paused } = pause;
  const { tone: stateTone, label } = state({ ...account, paused }, now);
  const old = staleness(account, now);
  const resets = savedResets(account, now);

  const primary = primaryLimit(account.limits);
  const used = primary?.usedFraction;
  const severity = primary ? limitSeverity(primary) : 'normal';
  const marked = severityMarks[severity];
  const reset = primary ? resetIn(primary, now) : undefined;
  const pausable = controls && account.pausable;
  // Each window with its pace, and whether the account is idle.
  const view = viewAccount(account, trends, now);
  // The second look, on hover over the name: who it is beyond its name, its saved resets and its pace.
  const details = [
    about(account),
    resets && !resets.lapsing ? resets.full : undefined,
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

  const primaryTag = primary ? limitTag(primary) : undefined;
  const others: OtherWindow[] = view.limits
    .filter(entry => entry.limit !== primary)
    .map(({ limit }) => {
      const share = limit.usedFraction;
      const severity = limitSeverity(limit);
      const full = resetIn(limit, now);
      // A window that resets with the main one says nothing new by saying when.
      const together =
        primary?.resetsAt !== undefined &&
        limit.resetsAt !== undefined &&
        Math.abs(Date.parse(limit.resetsAt) - Date.parse(primary.resetsAt)) < 3_600_000;
      const length = primaryTag?.split(' ')[0];
      const tag = limitTag(limit);
      const name = shortLimitLabel(limit);
      return {
        limit,
        tag: length && tag.startsWith(`${length} `) ? tag.slice(length.length + 1) : tag,
        share,
        severity,
        reset: together ? undefined : full,
        said:
          share === undefined
            ? `${name}: not reported`
            : `${name}: ${formatPercent(share)} used${severityMarks[severity]?.word ?? ''}${full ? `, resets in ${full}` : ''}`,
      };
    });

  return (
    <article
      aria-labelledby={headingId}
      data-severity={severity}
      data-chart={history === undefined ? 'none' : history ? 'history' : 'level'}
      className="group relative flex flex-col lg:flex-row"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-1 lg:w-136 lg:shrink-0 lg:flex-nowrap lg:gap-x-4 lg:border-r lg:border-border lg:py-3">
        {primary && used !== undefined ? (
          <p className="w-16 shrink-0 text-right lg:w-24">
            <span
              className={clsx('block text-heading font-semibold tabular-nums lg:text-display', figureClasses[severity])}
            >
              {marked && (
                <span aria-hidden="true" className="mr-1 text-body">
                  {marked.mark}
                </span>
              )}
              {formatPercent(used)}
            </span>
            <span
              className={clsx(
                'block text-micro tracking-caps uppercase',
                severity === 'normal' ? 'text-muted' : figureClasses[severity]
              )}
            >
              used{marked && <span className="sr-only">{marked.word}</span>}
            </span>
          </p>
        ) : (
          <p className="w-16 shrink-0 text-right text-micro text-muted lg:w-24">no usage reported</p>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 text-muted">
            <ProviderIcon provider={account.provider} size="md" />
            <h3 id={headingId} className="min-w-0 truncate text-title font-semibold text-foreground">
              <Link
                to="/accounts/$accountId"
                params={{ accountId: account.id }}
                title={details || undefined}
                className="underline-offset-4 hover:underline"
              >
                {accountTitle(account)}
              </Link>
            </h3>
            {/* Taking work is the normal state and says nothing; anything else is named. */}
            {stateTone !== 'ok' && (
              <span className="shrink-0">
                <StatusBadge tone={stateTone}>{label}</StatusBadge>
              </span>
            )}
            {/* A badge already says why an account is held back. On a narrow row only the place
                shows, so the name keeps its room; the reason is still heard. */}
            {priority && (
              <PriorityPill
                priority={priority}
                reason={priority.standing === 'last' && stateTone !== 'ok' ? 'never' : 'wide'}
              />
            )}
          </div>
          {/* One line under the name: the main window and when it resets, the other windows in
              use, and only when there is trouble, a saved reset to spend or old usage. */}
          {(primary || others.length > 0 || resets?.lapsing || old) && (
            <div className="truncate text-caption text-muted">
              {primary && (
                <span>
                  {shortLimitLabel(primary)}
                  {reset && (
                    <>
                      {' · resets in '}
                      <span className="font-semibold text-foreground tabular-nums">{reset}</span>
                    </>
                  )}
                </span>
              )}
              {others.length > 0 && (
                <ul aria-label="Other windows" className="inline">
                  {others.map(other => (
                    <WindowLine key={other.limit.id} window={other} />
                  ))}
                </ul>
              )}
              {resets?.lapsing && (
                <span data-testid="resets" title={resets.full} className="text-warn">
                  <span aria-hidden="true"> · ▲ {resets.short}</span>
                  <span className="sr-only">{resets.full}</span>
                </span>
              )}
              {old && <span> · {old}</span>}
            </div>
          )}
        </div>

        {pausable && (
          <div className="flex shrink-0">
            <PauseButton paused={paused} pending={pause.pending} onToggle={pause.toggle} />
          </div>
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
          cursor={cursor}
          onCursor={onCursor}
          traffic={traffic}
        />
      </div>
    </article>
  );
}
