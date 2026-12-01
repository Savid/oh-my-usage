import type { ReactNode } from 'react';

/** Which way a column is sorted. */
export type SortDirection = 'ascending' | 'descending';

export interface SortHeaderProps {
  children: ReactNode;

  /** Which way the table is sorted by this column; nothing when it is sorted by another. */
  direction?: SortDirection;

  /** Called when the header is picked: the table sorts by it, or turns about when it already does. */
  onSort: () => void;

  /** Where the header's words sit, as the column's figures do. @default 'start' */
  align?: 'start' | 'end';

  /** Spacing classes for the cell. */
  className?: string;
}
