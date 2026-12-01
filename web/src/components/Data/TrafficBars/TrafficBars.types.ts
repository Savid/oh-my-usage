import type { TrafficSeries } from '@/api';
import type { ChartGroup } from '@/lib/breakdown';
import type { Metric } from '@/lib/metrics';

export interface TrafficBarsProps {
  /** The traffic to draw, as getTraffic answers it: by minute or by hour. */
  series: TrafficSeries;

  /** What the chart shows, for assistive technology. */
  label: string;

  /** `band` is short, to sit in a row; `panel` is tall, for a chart of its own. */
  size?: 'band' | 'panel';

  /** When traffic began to be measured, as an ISO time. Steps before it are marked as estimates. */
  measuredSince?: string;

  /**
   * What the bars measure: the cost at API prices, tokens out or in,
   * requests, or the share read from a cache.
   * @default 'cost'
   */
  metric?: Metric;

  /**
   * How each of the series' groups is named and coloured, when it is by
   * session or client; without them it is by provider.
   */
  groups?: readonly ChartGroup[];

  /** The step pinned, by when it starts in milliseconds: read in place of the one under the pointer. */
  pinnedAt?: number;

  /**
   * Called with the start of the step clicked (or tapped), or with nothing
   * when it is the one already pinned; with it the bars read as clickable.
   */
  onPin?: (start: number | undefined) => void;
}
