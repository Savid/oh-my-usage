import type { ReactNode, RefObject } from 'react';

export interface FloatingProps {
  /** The element whose width the point is across: the chart. */
  anchor: RefObject<HTMLElement | null>;

  /** How far across the anchor, from 0 to 1, the point it stands beside is. */
  across: number;

  /** Where its top goes, in the window's pixels, read each time it is placed. */
  top: () => number;

  /**
   * Whether it takes the pointer: a pinned list does, to be picked from; a
   * tooltip that follows the pointer does not, so the chart under it keeps it.
   * @default true
   */
  interactive?: boolean;

  /** `list` is wide, for a list to pick from; `tip` is narrow, for a few figures. @default 'list' */
  size?: 'list' | 'tip';

  children: ReactNode;
}
