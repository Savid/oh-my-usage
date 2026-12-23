import type { Account } from '@/api';

export interface PlannedResetsProps {
  /** Every account; those the gateway plans no saved reset for are left out. */
  accounts: readonly Account[];

  /** The current time in milliseconds, for the countdowns and how old the plan is. */
  now: number;
}
