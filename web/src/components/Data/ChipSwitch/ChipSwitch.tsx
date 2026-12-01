import type { JSX } from 'react';
import clsx from 'clsx';
import type { ChipSwitchProps } from './ChipSwitch.types';

/**
 * A row of chips, one choice lit, as the live traffic picks what it shows: a
 * hairline chip each, the one picked outlined in the accent. A choice may
 * carry its own figure. On a narrow screen the row scrolls sideways.
 */
export function ChipSwitch<T extends string>({ label, options, value, onChange }: ChipSwitchProps<T>): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto">
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
          className={clsx(
            'flex h-6 shrink-0 items-center gap-1.5 rounded-sm border bg-surface px-2 text-micro whitespace-nowrap tabular-nums transition-colors',
            option.id === value
              ? 'border-accent text-foreground'
              : 'border-border text-muted hover:border-border-strong hover:text-foreground'
          )}
        >
          <span className="tracking-caps uppercase">{option.name}</span>
          {option.figure !== undefined && ' '}
          {option.figure !== undefined && <span className="font-semibold text-foreground">{option.figure}</span>}
        </button>
      ))}
    </div>
  );
}
