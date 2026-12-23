import type { Limit, Resets } from '@/api';

export interface SavedResetsProps {
  /** The account's saved limit resets; undefined when the provider reports none. */
  resets: Resets | undefined;

  /** The account's limits, to name what each reset would clear. */
  limits: readonly Limit[];

  /** Whether the gateway is on its way to spend the planned one by itself, so nobody has to. */
  onTrack?: boolean;

  /** The current time in milliseconds, for how long each has before it expires. */
  now: number;
}
