import type { Account } from '@/api';

export interface ResetStepsProps {
  /** The account whose saved reset the gateway plans for. */
  account: Account;

  /** The current time in milliseconds, for how far away each step is and how old the plan is. */
  now: number;
}
