import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { LimitForecast, PoolForecast } from '@/api';
import { listForecastsOptions } from '@/api/@tanstack/react-query.gen';

/**
 * How often the forecasts are read again: the server computes them at most
 * once a minute, and the stream does not carry them.
 */
const REFRESH_MS = 60_000;

export interface Forecasts {
  /** Each limit's forecast, by `accountId/limitId`; empty until they load, or when they cannot be read. */
  limits: ReadonlyMap<string, LimitForecast>;
  /** Each pool's forecast, by `provider/limitId`. */
  pools: ReadonlyMap<string, PoolForecast>;
}

const NONE: Forecasts = { limits: new Map(), pools: new Map() };

/** The key a limit's forecast is found under. */
export function limitKey(accountId: string, limitId: string): string {
  return `${accountId}/${limitId}`;
}

/** The key a pool's forecast is found under. */
export function poolKey(provider: string, limitId: string): string {
  return `${provider}/${limitId}`;
}

/**
 * Where every limit and pool is heading, as the server forecasts it. Nothing
 * while they load or when they fail: a forecast is never made up.
 */
export function useForecasts(): Forecasts {
  const query = useQuery({ ...listForecastsOptions(), refetchInterval: REFRESH_MS, placeholderData: keepPreviousData });
  const data = query.data;
  if (!data || query.isError) return NONE;

  return {
    limits: new Map(data.forecasts.map(forecast => [limitKey(forecast.accountId, forecast.limitId), forecast])),
    pools: new Map(data.pools.map(pool => [poolKey(pool.provider, pool.limitId), pool])),
  };
}
