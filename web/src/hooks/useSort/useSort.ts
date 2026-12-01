import { useState } from 'react';
import type { SortDirection } from '@/components/Data/SortHeader/SortHeader.types';

/** A column a table sorts by: what it reads of a row, and which way it sorts first. */
export interface SortColumn<Row> {
  value: (row: Row) => number | string;
  /** Which way a first pick sorts: the largest, latest or worst first for figures. @default 'descending' */
  first?: SortDirection;
}

/** A table's sort: its rows in order, and for each column which way it is sorted and how to pick it. */
export interface Sorted<Row, Key extends string> {
  rows: Row[];
  direction: (key: Key) => SortDirection | undefined;
  sortBy: (key: Key) => () => void;
}

/**
 * Sorts a table's rows by the column picked, which way it says first, and the
 * other way when it is picked again. Equal rows keep the order they came in;
 * without `initial`, so do all rows until a column is picked.
 */
export function useSort<Row, Key extends string>(
  rows: readonly Row[],
  columns: Record<Key, SortColumn<Row>>,
  initial?: NoInfer<Key>
): Sorted<Row, Key> {
  const [sort, setSort] = useState<{ key: Key; direction: SortDirection } | undefined>(
    initial === undefined ? undefined : { key: initial, direction: columns[initial].first ?? 'descending' }
  );
  const sorted = sort
    ? rows.toSorted((a, b) => {
        const one = columns[sort.key].value(a);
        const other = columns[sort.key].value(b);
        const sign = sort.direction === 'ascending' ? 1 : -1;
        return sign * (typeof one === 'string' ? one.localeCompare(String(other)) : one - Number(other));
      })
    : [...rows];

  return {
    rows: sorted,
    direction: key => (sort?.key === key ? sort.direction : undefined),
    sortBy: key => () =>
      setSort(current =>
        current?.key === key
          ? { key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' }
          : { key, direction: columns[key].first ?? 'descending' }
      ),
  };
}
