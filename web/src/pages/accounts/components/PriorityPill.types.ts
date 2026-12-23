import type { AccountPriority } from '@/api';

export interface PriorityPillProps {
  /** Where the gateway's own ranking would pick the account, and why. */
  priority: AccountPriority;

  /** The current time in milliseconds, for a reason that counts down. */
  now: number;

  /**
   * When the reason shows beside the place: `always`; `wide`, on a wide
   * screen only; `never`, where a badge already says it. A screen reader
   * hears it whenever it is hidden on a wide screen only.
   * @default 'always'
   */
  reason?: 'always' | 'wide' | 'never';
}
