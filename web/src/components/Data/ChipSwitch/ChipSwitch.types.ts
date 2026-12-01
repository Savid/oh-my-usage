import type { ReactNode } from 'react';

/** One choice on a chip switch. */
interface ChipOption<T extends string> {
  id: T;
  /** Its name, in capitals. */
  name: string;
  /** A figure beside the name, for a choice that carries its own (`412`, `$96`). */
  figure?: ReactNode;
}

export interface ChipSwitchProps<T extends string> {
  /** Names the group of chips to a screen reader: what the choice is. */
  label: string;

  /** The choices, in order. */
  options: readonly ChipOption<T>[];

  /** The choice made. */
  value: T;

  /** Called with the choice picked. */
  onChange: (value: T) => void;
}
