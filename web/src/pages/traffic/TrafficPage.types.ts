import type { GroupBy } from '@/lib/breakdown';
import type { Metric } from '@/lib/metrics';

export interface TrafficPageProps {
  /** What the charts show, from the link; tokens out without one. */
  metric?: Metric;

  /** Called with the choice when the switch is used; without it the page keeps its own. */
  onMetric?: (metric: Metric) => void;

  /** What the traffic is broken down by, from the link; by session without one, when the gateway keeps its log. */
  by?: GroupBy;

  /** Called with the choice when the breakdown switch is used; without it the page keeps its own. */
  onBy?: (by: GroupBy) => void;
}
