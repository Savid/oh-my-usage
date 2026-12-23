import type { Limit, LimitForecast, UsageSample } from '@/api';

export interface WindowMeterProps {
  /** The usage window to show. */
  limit: Limit;

  /** The account's provider, whose colour the meter wears. */
  provider: string;

  /** The account's recorded usage, of any limit; the recent pace is read from it. Empty when there is none. */
  samples: readonly UsageSample[];

  /** The server's forecast of it; without one, where it is heading is read from the recent pace. */
  forecast?: LimitForecast;

  /** Whether the gateway spends a saved reset on it before it would run out. */
  refills?: boolean;

  /** The current time in milliseconds. */
  now: number;
}
