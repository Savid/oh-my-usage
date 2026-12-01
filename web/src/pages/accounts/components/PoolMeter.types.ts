import type { Pool } from '@/lib/pools';
import type { PoolProjection } from '@/lib/timeline';

export interface PoolMeterProps {
  /** One usage window added up over a provider's accounts. */
  pool: Pool;

  /** The current time in milliseconds, for the time to the next reset. */
  now: number;

  /** Where the pool is heading at its seats' pace (`forecastPool`); none when it cannot be told. */
  forecast?: PoolProjection;
}
