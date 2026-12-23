import type { JSX } from 'react';
import clsx from 'clsx';
import { StatusBadge } from '@/components/Feedback/StatusBadge';
import { Panel } from '@/components/Layout/Panel';
import type { SavedReset } from '@/api';
import type { StatusTone } from '@/components/Feedback/StatusBadge/StatusBadge.types';
import { isLapsing, resetKind, resetWindow, shortLimitLabel } from '@/lib/accounts';
import { formatDateTime, formatShort } from '@/lib/format';
import type { SavedResetsProps } from './SavedResets.types';

/** Whether a reset can be spent now, as a badge; nothing when the provider does not say. */
function stateBadge(
  reset: SavedReset,
  cooldownUntil: string | undefined,
  now: number
): { tone: StatusTone; text: string } | undefined {
  switch (reset.state) {
    case 'ready':
      return { tone: 'ok', text: 'usable now' };
    case 'cooldown':
      return {
        tone: 'warn',
        text:
          cooldownUntil === undefined ? 'cooling down' : `usable in ${formatShort(Date.parse(cooldownUntil) - now)}`,
      };
    case 'unavailable':
      return { tone: 'neutral', text: 'not usable yet' };
    case 'unknown':
      return undefined;
  }
}

/**
 * The limit resets an account holds and has not spent, soonest expiry first:
 * what each is and what it clears (a full reset or a model's week), whether
 * it can be spent now, on cooldown or not yet, and when it expires, marked
 * when that is before its window resets and it must be spent in this one or
 * lost, or that the gateway plans to spend it. Spending one is done in omp,
 * not here.
 */
export function SavedResets({ resets, limits, onTrack = false, now }: SavedResetsProps): JSX.Element {
  // The provider gives a reset no ID: its key is what it says, numbered where two say the same.
  const seen = new Map<string, number>();
  const saved = (resets?.saved ?? []).map(reset => {
    const said = `${reset.title ?? ''}|${reset.clears.join(',')}|${reset.expiresAt ?? ''}`;
    const nth = seen.get(said) ?? 0;
    seen.set(said, nth + 1);
    const handled = onTrack && reset.planned === true;
    const lapsing = !handled && isLapsing(reset, limits, now);
    return {
      ...reset,
      key: `${said}#${nth}`,
      handled,
      lapsing,
      budget: lapsing ? resetWindow(reset, limits) : undefined,
      badge: stateBadge(reset, resets?.cooldownUntil, now),
    };
  });
  const undescribed = Math.max(0, (resets?.available ?? 0) - saved.length);
  const nameOf = (id: string): string => {
    const limit = limits.find(candidate => candidate.id === id);
    return limit ? shortLimitLabel(limit) : id;
  };

  const held = resets?.available ?? 0;

  return (
    <Panel
      title="Saved resets"
      count={held > 0 ? held : undefined}
      aside={held > 0 && resets?.usable !== undefined ? `${resets.usable} usable now` : undefined}
    >
      {held === 0 ? (
        <p className="px-4 py-3 text-caption text-muted">This account holds no saved resets.</p>
      ) : (
        <>
          {saved.length > 0 && (
            <ul className="flex flex-col divide-y divide-border">
              {saved.map(reset => (
                <li key={reset.key} className="flex flex-col gap-0.5 px-4 py-2.5">
                  <div className="flex items-baseline gap-2">
                    <span
                      data-testid="reset-kind"
                      className={clsx(
                        'shrink-0 rounded-sm px-1.5 text-micro font-semibold whitespace-nowrap',
                        reset.scope === 'full' ? 'bg-info-subtle text-info' : 'bg-raised text-muted'
                      )}
                    >
                      {resetKind(reset)}
                      {reset.remainingCount !== undefined && reset.remainingCount > 1 && ` ×${reset.remainingCount}`}
                    </span>
                    <span className="min-w-0 truncate text-body font-medium" title={reset.title}>
                      {reset.title ?? 'A limit reset'}
                    </span>
                    {reset.badge && (
                      <span className="ml-auto shrink-0">
                        <StatusBadge tone={reset.badge.tone}>{reset.badge.text}</StatusBadge>
                      </span>
                    )}
                  </div>
                  <p className="text-caption text-muted">
                    {reset.clears.length > 0
                      ? `Clears ${reset.clears.map(nameOf).join(', ')}`
                      : 'What it clears is not said'}
                    {' · '}
                    {reset.expiresAt === undefined ? (
                      'does not expire'
                    ) : reset.lapsing ? (
                      <span className="text-warn">
                        <span aria-hidden="true">▲ </span>
                        expires {formatDateTime(Date.parse(reset.expiresAt))}, in{' '}
                        <span className="font-semibold tabular-nums">
                          {formatShort(Date.parse(reset.expiresAt) - now)}
                        </span>
                        {reset.budget
                          ? `, before ${shortLimitLabel(reset.budget)} resets: spend it or lose it`
                          : ': spend it or lose it'}
                      </span>
                    ) : (
                      <>
                        expires {formatDateTime(Date.parse(reset.expiresAt))}, in{' '}
                        <span className="font-semibold text-foreground tabular-nums">
                          {formatShort(Date.parse(reset.expiresAt) - now)}
                        </span>
                        {reset.handled && '; the gateway plans to spend it'}
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {undescribed > 0 && (
            <p className={clsx('px-4 py-2.5 text-caption text-muted', saved.length > 0 && 'border-t border-border')}>
              {saved.length > 0 ? `And ${undescribed} more` : `${undescribed}`} the provider did not describe.
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
