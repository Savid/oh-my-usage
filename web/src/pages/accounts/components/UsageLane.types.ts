import type { Account, LimitForecast, TrafficSeries, UsageTrend } from '@/api';
import type { Span } from '@/lib/timeline';

export interface UsageLaneProps {
  /** The account whose windows the lane draws. */
  account: Account;

  /** Recorded usage; other accounts' trends are ignored. */
  trends: readonly UsageTrend[];

  /** The stretch of time every lane shares, past to future, in milliseconds. */
  span: Span;

  /** The current time in milliseconds: where the record ends and the forecast begins. */
  now: number;

  /** Whether the account is paused, as the row last heard: a pause hatches the lane at once. */
  paused: boolean;

  /** Where its main window is heading, as the server forecasts it; none draws no forecast. */
  forecast?: LimitForecast;

  /** The moment under the pointer on any lane, read on every lane; undefined when none is pointed at. */
  cursor?: number;

  /** Called with the moment under the pointer, and with undefined when it leaves. */
  onCursor?: (time: number | undefined) => void;

  /** Whether the moment read is pinned there by a click, holding as the pointer moves on: drawn in the accent. */
  pinned?: boolean;

  /** Called with the moment clicked: it pins it, or lets a pinned one go. */
  onPin?: (time: number | undefined) => void;

  /** The gateway's traffic by hour, drawn for an account that reports no usage window. */
  traffic?: TrafficSeries;
}
