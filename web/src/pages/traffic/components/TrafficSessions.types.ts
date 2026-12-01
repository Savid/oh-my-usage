import type { SessionList } from '@/api';

export interface TrafficSessionsProps {
  /** The conversations from the gateway's request log; absent while loading or when it could not be read. */
  list: SessionList | undefined;

  /** Whether the first read is still on its way. */
  pending: boolean;

  /** Whether the last read failed, so what is shown is the last that came. */
  failed: boolean;

  /** The current time in ms, for how long ago each conversation was last at work. */
  now: number;
}
