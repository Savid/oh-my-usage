import type { LiveView } from '@/lib/live';
import type { ProviderTone } from '@/lib/providerTones';

export interface LiveChartProps {
  /** The traffic read as rates by provider (`liveView`). */
  view: LiveView;

  /** How much time the chart's width shows, in milliseconds; the newest point is at the right edge. */
  span: number;

  /** The point being read, by its index in the view; nothing when none is. */
  scrub?: number;

  /** Called with the point nearest the pointer as it moves over the chart, and with nothing when it leaves. */
  onScrub: (index: number | undefined) => void;

  /**
   * Called with the point nearest where the chart was clicked or tapped, or
   * nothing left of the first; with it the chart reads as clickable.
   */
  onSelect?: (index: number | undefined) => void;

  /** Whether the point read is pinned there: its crosshair is drawn in the accent, not following the pointer. */
  pinned?: boolean;

  /**
   * How each layer's key is coloured: a provider in its own colour unless the
   * caller draws groups of its own (sessions, clients).
   * @default providerTone
   */
  toneOf?: (key: string) => ProviderTone;

  /** Sizing and placing classes for the box the chart fills. */
  className?: string;
}
