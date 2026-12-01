import type { Traffic } from '@/api';
import type { Pool } from '@/lib/pools';
import type { PoolProjection } from '@/lib/timeline';

export interface FleetBandProps {
  /** One pool per provider: the window its accounts live on (`headlinePools`). */
  pools: readonly Pool[];

  /** Where each provider's pool is heading, by provider (`forecastPool`); a pool without one shows none. */
  forecasts?: ReadonlyMap<string, PoolProjection>;

  /** The traffic, once read; with no broker, `available` is false and no traffic is shown. */
  traffic?: Traffic;

  /** Where reading the traffic stands: `pending` before the first answer, `error` when there is none. */
  trafficStatus: 'pending' | 'error' | 'success';

  /** What the priced accounts cost a month together, to weigh the week's traffic against. */
  monthlyUsd?: number;

  /** The current time in milliseconds, for resets and the reading's age. */
  now: number;
}
