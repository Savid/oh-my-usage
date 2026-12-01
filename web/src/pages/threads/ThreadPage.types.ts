export interface ThreadPageProps {
  /** The client that named the conversation, e.g. `amp`. */
  source: string;

  /** Its name in that client, e.g. Amp's `T-…`. */
  threadId: string;
}
