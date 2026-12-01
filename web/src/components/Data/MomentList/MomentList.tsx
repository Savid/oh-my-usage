import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { GroupMark } from '@/components/Data/GroupMark';
import type { MomentEntry, MomentListProps } from './MomentList.types';

/** Highest first; a share of nothing last. Ties keep their order. */
function byValue(one: MomentEntry, other: MomentEntry): number {
  return (other.value ?? -1) - (one.value ?? -1);
}

/**
 * Every group at a moment a chart is pinned at, highest first, each with its
 * figure and a bar against the highest: those the chart draws in their colour,
 * the rest in grey. A session leads to its page. Nothing is added up into
 * "other": every group is named. It is closed by its own button, which lets
 * the moment go.
 */
export function MomentList({
  title,
  entries,
  noun,
  format,
  suffix,
  adds,
  failed = false,
  onRelease,
  className,
}: MomentListProps): JSX.Element {
  const sorted = entries ? [...entries].sort(byValue) : [];
  const top = Math.max(0, ...sorted.map(entry => entry.value ?? 0));
  const total = sorted.reduce((sum, entry) => sum + (entry.value ?? 0), 0);

  return (
    <section
      aria-label={`Pinned at ${title}`}
      className={clsx(
        'pointer-events-auto flex min-h-0 flex-col rounded-md border border-border-strong bg-surface text-caption',
        className
      )}
    >
      <header className="flex items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-3">
        <h3 className="min-w-0 truncate text-micro font-semibold tabular-nums">{title}</h3>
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
      </header>

      {entries === undefined ? (
        <p role={failed ? 'alert' : 'status'} className="px-3 py-2 text-muted">
          {failed ? `Could not read the ${noun[1]}.` : `Reading the ${noun[1]}…`}
        </p>
      ) : sorted.length === 0 ? (
        <p className="px-3 py-2 text-muted">Nothing passed at this moment.</p>
      ) : (
        <>
          <p className="px-3 pt-1.5 text-micro text-muted tabular-nums">
            {sorted.length} {sorted.length === 1 ? noun[0] : noun[1]}
            {adds && (
              <>
                {' · '}
                <span className="font-semibold text-foreground">{format(total)}</span>
                {suffix}
              </>
            )}
          </p>
          <ul className="min-h-0 overflow-y-auto px-1.5 py-1">
            {sorted.map(({ group, drawn, value }) => {
              const line = (
                <>
                  <GroupMark
                    group={drawn ? group : { ...group, other: true, tone: { ...group.tone, icon: 'text-muted' } }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-foreground">{group.name}</span>
                    {group.detail && <span className="text-muted"> {group.detail}</span>}
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1 w-10 shrink-0">
                    <rect width="100" height="1" className="fill-raised" />
                    <rect
                      width={top > 0 && value ? Math.max(2, (value / top) * 100) : 0}
                      height="1"
                      className={drawn ? group.tone.fill : 'fill-mono'}
                    />
                  </svg>
                  <span className="w-16 shrink-0 text-right tabular-nums">
                    {value === undefined ? (
                      <span className="text-muted">—</span>
                    ) : (
                      <>
                        <span className="font-semibold text-foreground">{format(value)}</span>
                        <span className="text-muted">{suffix}</span>
                      </>
                    )}
                  </span>
                </>
              );
              return (
                <li key={group.key + group.name}>
                  {group.session ? (
                    <Link
                      to="/sessions/$source/$sessionId"
                      params={group.session}
                      className="group flex items-center gap-2 rounded-sm px-1.5 py-1 hover:bg-raised"
                    >
                      <span className="sr-only">Open session </span>
                      {line}
                      <span aria-hidden="true" className="text-muted group-hover:text-accent">
                        →
                      </span>
                    </Link>
                  ) : (
                    <span className="flex items-center gap-2 px-1.5 py-1 pr-5">{line}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
