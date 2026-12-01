export interface AccountTrafficProps {
  /** The account whose requests are shown: those the gateway logged as answered by its credential. */
  accountId: string;

  /** The current time in ms, for how long ago each session was last at work. */
  now: number;
}
