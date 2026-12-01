import type { ThreadRequest, ThreadSummary } from '@/api';

const SOURCE_NAMES: Record<string, string> = { amp: 'Amp', 'claude-code': 'Claude Code' };

/** The client that named a conversation, as people call it: "Amp", "Claude Code". */
export function threadSourceName(source: string): string {
  return SOURCE_NAMES[source] ?? source;
}

/**
 * A conversation's id, short enough for a table: Amp's `T-01a22ffc-571c-…`
 * keeps its first two groups, anything else its first twelve characters.
 */
export function shortThreadId(id: string): string {
  const groups = id.split('-');
  if (id.startsWith('T-') && groups.length > 3) return `${groups.slice(0, 3).join('-')}…`;
  return id.length > 14 ? `${id.slice(0, 12)}…` : id;
}

/** Where the client shows the conversation, when it has a page for it: Amp's thread. */
export function threadLink(thread: Pick<ThreadSummary, 'source' | 'threadId'>): string | undefined {
  return thread.source === 'amp' ? `https://ampcode.com/threads/${encodeURIComponent(thread.threadId)}` : undefined;
}

/**
 * How many times a conversation started over at the provider after it began:
 * each request that found none of the gateway's state but the first. Every
 * restart writes the whole history to the cache again.
 */
export function threadRestarts(thread: Pick<ThreadSummary, 'newSessions'>): number {
  return Math.max(0, thread.newSessions - 1);
}

/** How a request went on from the one before, in a few words, and whether that is trouble. */
export interface RequestContinuity {
  label: string;
  restart: boolean;
}

/**
 * How a request found the gateway's state for its conversation: going on with
 * what it held (`+2 messages`), by the client's key, or starting over. The
 * first request of a conversation always starts; any later one that does is
 * a restart.
 */
export function requestContinuity(request: ThreadRequest, first: boolean): RequestContinuity {
  const { found, appended } = request.session;
  if (found === 'new') return first ? { label: 'started', restart: false } : { label: 'started over', restart: true };
  if (found === 'history') return { label: appended === 1 ? '+1 message' : `+${appended} messages`, restart: false };
  if (found === 'client-key') return { label: 'by key', restart: false };
  return { label: found, restart: false };
}
