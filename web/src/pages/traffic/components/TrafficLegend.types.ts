import type { RowGroup } from '@/lib/breakdown';

/** One line of the legend: a group, what it came to, and whether it is drawn on its own. */
export type LegendRow = RowGroup;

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
