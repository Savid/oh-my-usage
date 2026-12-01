import type { JSX } from 'react';
import clsx from 'clsx';
import { formatDateTime, formatPercent } from '@/lib/format';

/** One window at the moment read: its name, its line's colour, and its share then. */
export interface QuotaTipLine {
  key: string;
  name: string;
  /** The text colour class of its line. */
  colour: string;
  /** The fill class of its line, for its bar. */
  fill: string;
  value: number | undefined;
}

/**
 * A moment of an account's quota chart, beside the line: every window's
 * share then, each in its line's colour with a bar of it, a spent window in
 * the danger colour. Pinned, it can be released; following the pointer, it
 * only shows.
 */
export function QuotaTip({
  at,
  lines,
  pinned,
  onRelease,
}: {
  at: number;
  lines: readonly QuotaTipLine[];
  pinned: boolean;
  onRelease: () => void;
}): JSX.Element {
  const title = formatDateTime(at);
  return (
    <section
      aria-label={pinned ? `Pinned at ${title}` : undefined}
      aria-hidden={pinned ? undefined : true}
      className={clsx(
        'flex flex-col rounded-md border bg-surface text-caption',
        pinned ? 'pointer-events-auto border-accent' : 'border-border-strong'
      )}
    >
      <header className="flex items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-3">
        <h3 className="min-w-0 truncate text-micro font-semibold tabular-nums">{title}</h3>
        {pinned ? (
          <button
            type="button"
            aria-label="Release"
            onClick={onRelease}
            className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-raised hover:text-foreground"
          >
            <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5">
              <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        ) : (
          <span className="ml-auto flex h-6 items-center text-micro text-muted">click to pin</span>
        )}
      </header>
      <ul className="flex flex-col gap-1 px-3 py-2 tabular-nums">
        {lines.map(line => {
          const spent = line.value !== undefined && line.value >= 1;
          return (
            <li key={line.key} className="flex items-center gap-2">
              <svg aria-hidden="true" viewBox="0 0 12 2" className={clsx('h-0.5 w-3 shrink-0', line.colour)}>
                <rect width="12" height="2" rx="1" className="fill-current" />
              </svg>
              <span className="min-w-0 flex-1 truncate text-muted">{line.name}</span>
              <svg aria-hidden="true" viewBox="0 0 100 4" preserveAspectRatio="none" className="h-1 w-14 shrink-0">
                <rect width="100" height="4" rx="2" className="fill-raised" />
                {line.value !== undefined && line.value > 0 && (
                  <rect
                    width={Math.max(3, Math.min(1, line.value) * 100)}
                    height="4"
                    rx="2"
                    className={spent ? 'fill-danger' : line.fill}
                  />
                )}
              </svg>
              <span
                className={clsx(
                  'w-10 text-right',
                  line.value === undefined ? 'text-muted' : spent ? 'font-semibold text-danger' : 'font-semibold'
                )}
              >
                {line.value === undefined ? '—' : formatPercent(line.value)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
