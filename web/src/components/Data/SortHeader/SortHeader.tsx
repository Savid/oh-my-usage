import type { JSX } from 'react';
import clsx from 'clsx';
import type { SortHeaderProps } from './SortHeader.types';

/** The arrows beside a header: the one way it is sorted, or both, faint, when it is not. */
function SortArrows({ direction }: { direction: SortHeaderProps['direction'] }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 8 12"
      className={clsx('h-3 w-2 shrink-0', direction ? 'text-accent' : 'text-border-strong group-hover:text-muted')}
    >
      {direction !== 'descending' && (
        <path d="M1 4.5 4 1.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      )}
      {direction !== 'ascending' && (
        <path d="M1 7.5 4 10.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      )}
    </svg>
  );
}

/**
 * A column header that sorts its table: picked, the table sorts by it, and
 * picked again, the other way. Arrows say which way, and `aria-sort` says it
 * to a screen reader.
 */
export function SortHeader({ children, direction, onSort, align = 'start', className }: SortHeaderProps): JSX.Element {
  return (
    <th
      scope="col"
      aria-sort={direction ?? 'none'}
      className={clsx('font-semibold whitespace-nowrap', align === 'end' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={onSort}
        className={clsx(
          'group inline-flex items-center gap-1 rounded-sm tracking-caps uppercase hover:text-foreground',
          align === 'end' && 'flex-row-reverse',
          direction && 'text-foreground'
        )}
      >
        <span>{children}</span>
        <SortArrows direction={direction} />
      </button>
    </th>
  );
}
