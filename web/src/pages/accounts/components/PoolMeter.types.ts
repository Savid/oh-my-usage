import type { PoolForecast } from '@/api';
import type { Pool } from '@/lib/pools';

export interface PoolMeterProps {
  /** One usage window added up over a provider's accounts. */
  pool: Pool;

  /** The current time in milliseconds, for the time to the next reset and to a run-out. */
  now: number;

  /** The server's simulation of the pool: what it wastes and whether it runs out; none when it cannot be told. */
  forecast?: PoolForecast;
}
