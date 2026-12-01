import type { TrafficCounts } from '@/api';
import type { ChartGroup } from '@/lib/breakdown';

/** One line of the legend: a group and what it came to. */
export interface LegendRow {
  group: ChartGroup;
  counts: TrafficCounts;
  /** Whether the chart draws it on its own, so it can be shown alone; past the top it is part of Other. */
  drawn: boolean;
}

export interface TrafficLegendProps {
  /** The groups, costliest first. */
  rows: readonly LegendRow[];

  /** What the groups are, for the first column's head: Session, Client or Provider. */
  noun: string;

  /** The key of the group shown alone, if one is. */
  isolated?: string;

  /** Called with a group's key to show it alone, or with nothing to show them all again. */
  onIsolate: (key: string | undefined) => void;
}
