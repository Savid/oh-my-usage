import type { JSX } from 'react';
import clsx from 'clsx';
import type { AccountPriority } from '@/api';
import { priorityBehind, priorityReason } from '@/lib/accounts';
import { ordinal } from '@/lib/format';
import type { PriorityPillProps } from './PriorityPill.types';

// Information, not trouble: blue for an account the gateway picks, grey for one it holds back.
const priorityClasses: Record<AccountPriority['standing'], string> = {
  ranked: 'bg-info-subtle text-info',
  later: 'bg-raised text-muted',
  last: 'bg-raised text-muted',
};

/**
 * Where the gateway's own ranking would pick an account for a new
 * conversation, and why, in a few quiet words on a tinted pill: `1st · 30%
 * left`, `later · 5h nearly full`, `last`. Pointing at it says what put it
 * behind the account before it.
 */
export function PriorityPill({ priority, now, reason = 'always' }: PriorityPillProps): JSX.Element {
  return (
    <span
      data-testid="priority"
      data-standing={priority.standing}
      title={priorityBehind(priority)}
      className={clsx('shrink-0 rounded-sm px-1.5 text-micro whitespace-nowrap', priorityClasses[priority.standing])}
    >
      <span className="sr-only">Gateway pick: </span>
      <span className="font-semibold">{priority.rank === undefined ? priority.standing : ordinal(priority.rank)}</span>
      {reason !== 'never' && (
        <span className={clsx(reason === 'wide' && 'sr-only lg:not-sr-only')}> · {priorityReason(priority, now)}</span>
      )}
    </span>
  );
}
