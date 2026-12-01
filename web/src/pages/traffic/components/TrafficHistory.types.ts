import type { Traffic } from '@/api';
import type { GroupBy } from '@/lib/breakdown';
import type { Metric } from '@/lib/metrics';

/** The stretches of time the history shows. */
export type HistoryRange = 'hour' | 'day' | 'week';

export interface TrafficHistoryProps {
  /** The traffic as the broker counts it, by provider. */
  traffic: Traffic;

  /** What the traffic is broken down by; sessions and clients are read from the gateway's request log. */
  by: GroupBy;

  /** What the bars show. */
  metric: Metric;

  /** How much time: the hour by minute, the day by quarter hour or the week by hour. */
  range: HistoryRange;
}
