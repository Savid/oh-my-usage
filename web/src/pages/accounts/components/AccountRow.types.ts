import type { Account, TrafficSeries, UsageTrend } from '@/api';
import type { Priority } from '@/lib/priority';
import type { Span } from '@/lib/timeline';

export interface AccountRowProps {
  /** The account to show. */
  account: Account;

  /** Recorded usage, for the row's lane; other accounts' trends are ignored. */
  trends: readonly UsageTrend[];

  /** The stretch of time every row's lane shares, past to future, in milliseconds. */
  span: Span;

  /** The current time in milliseconds, for ages, countdowns and where the lane's record ends. */
  now: number;

  /** Whether a broker is configured, so the account can be paused. */
  controls: boolean;

  /** Where the gateway would pick it, and why; absent for an account it does not pick. */
  priority?: Priority;

  /** The moment under the pointer on any row's lane, read on this one too. */
  cursor?: number;

  /** Called with the moment under the pointer on this row's lane, and with undefined when it leaves. */
  onCursor?: (time: number | undefined) => void;

  /** The gateway's traffic by hour, drawn in the lane of an account that reports no usage window. */
  traffic?: TrafficSeries;
}
