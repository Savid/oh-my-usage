import type { Span } from '@/lib/timeline';

export interface TimelineAxisProps {
  /** The stretch of time every lane shares, in milliseconds. */
  span: Span;

  /** The current time in milliseconds, where the record ends and the forecast begins. */
  now: number;

  /** The moment under the pointer on any lane, named on the axis; undefined when none is pointed at. */
  cursor?: number;

  /** Whether that moment is pinned by a click: named as pinned, in the accent. */
  pinned?: boolean;
}
