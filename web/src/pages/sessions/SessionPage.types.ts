export interface SessionPageProps {
  /** The client that named the conversation, e.g. `amp`. */
  source: string;

  /** Its name in that client, e.g. Amp's `T-…`. */
  sessionId: string;
}
