import type { TrafficWindow } from '@/api';

export interface TrafficTotalsProps {
  /** The last hour, day and week, as getTraffic answers them. */
  windows: readonly TrafficWindow[];
}
