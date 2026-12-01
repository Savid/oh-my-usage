import type { JSX } from 'react';
import clsx from 'clsx';

/**
 * A window's reset, drawn: an arrow coming round on itself, in the colour of
 * the text it stands in. A drawn mark, as the ↻ glyph falls back to another
 * font and sits unevenly. Decoration: the words beside it say what resets.
 */
export function ResetIcon({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={clsx('size-2.5 shrink-0', className)}
    >
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}
