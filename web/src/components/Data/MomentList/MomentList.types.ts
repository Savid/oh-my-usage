import type { ChartGroup } from '@/lib/breakdown';

/** One group at the moment: who, whether the chart draws it in its colour, and its figure. */
export interface MomentEntry {
  group: ChartGroup;
  /** Whether the chart draws it on its own, in its colour; the rest are grey. */
  drawn: boolean;
  /** Its figure at the moment; nothing for a share of nothing. */
  value: number | undefined;
}

export interface MomentListProps {
  /** When the moment is, as its heading says it: "14:02:31 · 3m before". */
  title: string;

  /** Every group at the moment, in any order; listed highest first. Nothing while they load. */
  entries?: readonly MomentEntry[];

  /** What a group is called, one and many: `['session', 'sessions']`. */
  noun: readonly [string, string];

  /** How a figure reads, and what follows it. */
  format: (value: number) => string;
  suffix: string;

  /** Whether the figures add up to a whole worth naming: rates do, shares do not. */
  adds: boolean;

  /** Whether the groups could not be read. */
  failed?: boolean;

  /** Called when the list is closed, letting the moment go. */
  onRelease: () => void;

  /** Placing classes. */
  className?: string;
}
