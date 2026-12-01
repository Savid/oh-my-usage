import type { RequestUsage, SessionRequest, SessionSummary, TrafficCounts } from '@/api';

const SOURCE_NAMES: Record<string, string> = { amp: 'Amp', 'claude-code': 'Claude Code', codex: 'Codex' };

/** The client that named a conversation, as people call it: "Amp", "Claude Code", "Codex". */
export function sessionSourceName(source: string): string {
  return SOURCE_NAMES[source] ?? source;
}

/**
 * A conversation's id, short enough for a table: Amp's `T-01a22ffc-571c-…`
 * keeps its first two groups, anything else its first twelve characters.
 */
export function shortSessionId(id: string): string {
  const groups = id.split('-');
  if (id.startsWith('T-') && groups.length > 3) return `${groups.slice(0, 3).join('-')}…`;
  return id.length > 14 ? `${id.slice(0, 12)}…` : id;
}

/**
 * Whether a conversation has a page here. The gateway takes any visible
 * ASCII for an id; one with a slash cannot be addressed, and `.` or `..`
 * would be read as a step up the path.
 */
export function sessionRoutable(id: string): boolean {
  return !id.includes('/') && id !== '.' && id !== '..';
}

/** Where the client shows the conversation, when it has a page for it: Amp's thread. */
export function sessionLink(session: Pick<SessionSummary, 'source' | 'sessionId'>): string | undefined {
  return session.source === 'amp' ? `https://ampcode.com/threads/${encodeURIComponent(session.sessionId)}` : undefined;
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
export function requestContinuity(request: SessionRequest): RequestContinuity {
  const { found, appended } = request.state;
  if (request.restart) return { label: 'started over', restart: true };
  if (found === 'new') return { label: 'started', restart: false };
  if (found === 'history') return { label: appended === 1 ? '+1 message' : `+${appended} messages`, restart: false };
  if (found === 'client-key') return { label: 'by key', restart: false };
  return { label: found, restart: false };
}

/** The tokens a request sent as context: what it read from the cache, wrote to it, and sent uncached. */
export function contextTokens(
  usage: Pick<RequestUsage, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>
): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

/** The share of the context read from the cache; undefined when nothing was sent. */
export function cacheHitRate(
  usage: Pick<TrafficCounts, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>
): number | undefined {
  const sent = contextTokens(usage);
  return sent > 0 ? usage.cacheReadTokens / sent : undefined;
}

/** A cache write this large is a miss worth a look, when it is also this share of the request's context. */
const MISS_TOKENS = 20_000;
const MISS_SHARE = 0.25;

/**
 * Whether a request missed the cache: it started the conversation over, or
 * wrote a large share of its context to the cache again although it went on
 * from the state the gateway held (a changed system prompt, a dropped thinking
 * block, an expired entry).
 */
export function isCacheMiss(request: SessionRequest): boolean {
  if (request.restart) return true;
  const { cacheWriteTokens } = request.usage;
  return (
    request.state.found !== 'new' &&
    cacheWriteTokens >= MISS_TOKENS &&
    cacheWriteTokens >= MISS_SHARE * contextTokens(request.usage)
  );
}

/** What Anthropic bills each kind of input token, as a multiple of uncached input. */
const ANTHROPIC_RATES = { input: 1, cacheRead: 0.1, cacheWrite: 1.25 };

/** How a context's input cost divides between uncached input, cache reads and cache writes. */
export interface InputCostShares {
  input: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * The share of input cost each kind of context token took, at Anthropic's
 * rates (a cache write 1.25 times uncached input, a read a tenth). A
 * conversation that writes a few percent of its tokens can spend most of its
 * input cost on them. Undefined when nothing was sent.
 */
export function anthropicInputCostShares(
  usage: Pick<TrafficCounts, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>
): InputCostShares | undefined {
  const input = usage.inputTokens * ANTHROPIC_RATES.input;
  const cacheRead = usage.cacheReadTokens * ANTHROPIC_RATES.cacheRead;
  const cacheWrite = usage.cacheWriteTokens * ANTHROPIC_RATES.cacheWrite;
  const total = input + cacheRead + cacheWrite;
  if (total <= 0) return undefined;
  return { input: input / total, cacheRead: cacheRead / total, cacheWrite: cacheWrite / total };
}
