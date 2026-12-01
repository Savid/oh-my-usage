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

/**
 * Whether a conversation has a page here. The gateway takes any visible
 * ASCII for an id; one with a slash cannot be addressed, and `.` or `..`
 * would be read as a step up the path.
 */
export function threadRoutable(id: string): boolean {
  return !id.includes('/') && id !== '.' && id !== '..';
}

/** Where the client shows the conversation, when it has a page for it: Amp's thread. */
export function threadLink(thread: Pick<ThreadSummary, 'source' | 'threadId'>): string | undefined {
  return thread.source === 'amp' ? `https://ampcode.com/threads/${encodeURIComponent(thread.threadId)}` : undefined;
}

/** How a request went on from the one before, in a few words, and whether that is trouble. */
export interface RequestContinuity {
  label: string;
  restart: boolean;
}

/**
 * How a request found the gateway's state for its conversation: going on with
 * what it held (`+2 messages`), by the client's key, or starting. The gateway
 * keeps its state per model, so the first request to each model starts; one
 * the daemon judged a restart started the conversation over.
 */
export function requestContinuity(request: ThreadRequest): RequestContinuity {
  const { found, appended } = request.session;
  if (request.restart) return { label: 'started over', restart: true };
  if (found === 'new') return { label: 'started', restart: false };
  if (found === 'history') return { label: appended === 1 ? '+1 message' : `+${appended} messages`, restart: false };
  if (found === 'client-key') return { label: 'by key', restart: false };
  return { label: found, restart: false };
}
