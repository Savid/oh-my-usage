import { delay, http, HttpResponse } from 'msw';
import type { Thread, ThreadList, ThreadRequest, ThreadSummary } from '@/api';
import { at } from '@/test-utils/time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const AMP_THREAD = 'T-01a22ffc-571c-7628-8229-fd8109e1a25f';

/** An Amp thread of about 470k tokens that started over twice, rewriting its history to the cache each time. */
const restartingThread: ThreadSummary = {
  source: 'amp',
  threadId: AMP_THREAD,
  app: 'amp',
  hostname: 'omp-key-proxy',
  models: ['claude-opus-5'],
  firstAt: at(-2 * HOUR),
  lastAt: at(-40_000),
  restarts: 2,
  peakContextTokens: 470_510,
  counts: {
    requests: 412,
    inputTokens: 4120,
    outputTokens: 198_000,
    cacheReadTokens: 152_000_000,
    cacheWriteTokens: 1_910_000,
    costUsd: 96.4,
  },
};

/** A Claude Code session on two models that went on from its key throughout: starting each model is no restart. */
const steadyThread: ThreadSummary = {
  source: 'claude-code',
  threadId: '8f4c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b',
  app: 'claude-code',
  hostname: 'laptop',
  models: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
  firstAt: at(-26 * HOUR),
  lastAt: at(-5 * HOUR),
  restarts: 0,
  peakContextTokens: 168_000,
  counts: {
    requests: 57,
    inputTokens: 570,
    outputTokens: 31_000,
    cacheReadTokens: 4_800_000,
    cacheWriteTokens: 96_000,
    costUsd: 4.12,
  },
};

/** Two conversations in the last week, the most recent first. */
export const threadsFixture: ThreadList = {
  available: true,
  updatedAt: at(-5000),
  missedRequests: 0,
  threads: [restartingThread, steadyThread],
};

function request(
  n: number,
  startedAt: number,
  found: string,
  appended: number,
  usage: Partial<ThreadRequest['usage']>,
  restart = false
): ThreadRequest {
  return {
    requestId: `req-${n}`,
    startedAt: at(startedAt),
    finishedAt: at(startedAt + 20_000),
    format: 'anthropic-messages',
    stream: true,
    requestedModel: 'claude-opus-5',
    provider: 'anthropic',
    model: 'claude-opus-5',
    credentialId: 11,
    stopReason: 'toolUse',
    session: { id: found === 'new' ? `session-${n}` : 'session-1', found, appended },
    restart,
    usage: { inputTokens: 10, outputTokens: 480, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.2, ...usage },
  };
}

/** The restarting thread's newest requests: it starts over, goes on, starts over again, and goes on. */
export const threadFixture: Thread = {
  summary: restartingThread,
  requests: [
    request(1, -6 * MINUTE, 'new', 0, { cacheWriteTokens: 452_000, costUsd: 8.5 }, true),
    request(2, -5 * MINUTE, 'history', 2, { cacheReadTokens: 452_000, cacheWriteTokens: 2100, costUsd: 0.31 }),
    request(3, -4 * MINUTE, 'history', 2, { cacheReadTokens: 454_100, cacheWriteTokens: 1900, costUsd: 0.3 }),
    request(4, -3 * MINUTE, 'new', 0, { cacheWriteTokens: 468_000, costUsd: 8.8 }, true),
    {
      ...request(5, -2 * MINUTE, 'history', 2, { cacheReadTokens: 468_000, cacheWriteTokens: 2300, costUsd: 0.33 }),
      stopReason: 'stop',
    },
  ],
};

/** Opus 5 at API prices, per token: what the long thread's requests cost. */
const OPUS = { input: 5e-6, cacheRead: 0.5e-6, cacheWrite: 6.25e-6, output: 25e-6 };

/**
 * An Amp thread at work for two hours, as the gateway logs it: its context
 * grows by a few thousand tokens a turn, read from the cache and the new turn
 * written to it. On the way it starts over twice (each restart writes the
 * whole context again), makes a short side call to Haiku (that model's own
 * start, no restart), and once rewrites a third of its context although it
 * went on (a changed system prompt, say). Built against `at`, so a showcase
 * can count from the real clock.
 */
export function buildLongThread(at: (ms: number) => string, threadId = AMP_THREAD): Thread {
  const count = 140;
  const span = 2 * HOUR;
  const requests: ThreadRequest[] = [];
  let context = 38_000;

  for (let n = 1; n <= count; n++) {
    const start = -span + Math.round(((n - 1) / (count - 1)) * (span - 40_000));
    const turn = 2200 + ((n * 7919) % 2600);
    const output = 300 + ((n * 104_729) % 1400);
    let read = context;
    let write = turn;
    let found = 'history';
    let restart = false;
    let model = 'claude-opus-5';

    if (n === 1) {
      read = 0;
      write = context;
      found = 'new';
    } else if (n === 48 || n === 121) {
      read = 0;
      write = context + turn;
      found = 'new';
      restart = true;
    } else if (n === 63) {
      model = 'claude-haiku-5-5';
      read = 0;
      write = 11_400;
      found = 'new';
    } else if (n === 96) {
      read = Math.round(context * 0.62);
      write = context - read + turn;
    }

    if (model === 'claude-opus-5') context += turn;
    const input = 6 + (n % 9);
    const costUsd = input * OPUS.input + read * OPUS.cacheRead + write * OPUS.cacheWrite + output * OPUS.output;
    requests.push({
      requestId: `req-${String(n).padStart(3, '0')}`,
      startedAt: at(start),
      finishedAt: at(start + 9000 + ((n * 31) % 20) * 1000),
      format: 'anthropic-messages',
      stream: true,
      requestedModel: model,
      provider: 'anthropic',
      model,
      credentialId: n < 80 ? 11 : 14,
      stopReason: n === count ? 'stop' : 'toolUse',
      session: { id: `session-${restart || n === 1 ? n : 1}`, found, appended: found === 'history' ? 2 : 0 },
      restart,
      usage: {
        inputTokens: input,
        outputTokens: output,
        cacheReadTokens: read,
        cacheWriteTokens: write,
        costUsd: Math.round(costUsd * 10_000) / 10_000,
      },
    });
  }

  const sum = (pick: (request: ThreadRequest) => number): number =>
    requests.reduce((total, request) => total + pick(request), 0);
  return {
    summary: {
      source: 'amp',
      threadId,
      app: 'amp',
      hostname: 'omp-key-proxy',
      models: ['claude-haiku-5-5', 'claude-opus-5'],
      firstAt: requests[0]!.startedAt,
      lastAt: requests[count - 1]!.finishedAt,
      restarts: 2,
      peakContextTokens: Math.max(
        ...requests.map(r => r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens)
      ),
      counts: {
        requests: count,
        inputTokens: sum(r => r.usage.inputTokens),
        outputTokens: sum(r => r.usage.outputTokens),
        cacheReadTokens: sum(r => r.usage.cacheReadTokens),
        cacheWriteTokens: sum(r => r.usage.cacheWriteTokens),
        costUsd: Math.round(sum(r => r.usage.costUsd) * 100) / 100,
      },
    },
    requests,
  };
}

/** The long thread, against NOW_MS. */
export const longThreadFixture: Thread = buildLongThread(at);

/** A stock gateway: it serves no request log. */
const unavailableThreadsFixture: ThreadList = { available: false, missedRequests: 0, threads: [] };

/** The gateway stopped answering: what was read, and why it is old. */
export const staleThreadsFixture: ThreadList = {
  ...threadsFixture,
  updatedAt: at(-12 * MINUTE),
  error: 'GET /v1/usage/requests: connection refused',
  missedRequests: 37,
};

const THREADS = '/api/v1/threads';
const THREAD = '/api/v1/threads/:source/:threadId';

/** MSW handlers for GET /api/v1/threads. */
export const threadsHandlers = {
  ok: http.get(THREADS, () => HttpResponse.json(threadsFixture)),
  empty: http.get(THREADS, () => HttpResponse.json({ ...threadsFixture, threads: [] })),
  unavailable: http.get(THREADS, () => HttpResponse.json(unavailableThreadsFixture)),
  stale: http.get(THREADS, () => HttpResponse.json(staleThreadsFixture)),
  down: http.get(THREADS, () => new HttpResponse(null, { status: 502 })),
  pending: http.get(THREADS, async () => {
    await delay('infinite');
    return HttpResponse.json(threadsFixture);
  }),
};

/** MSW handlers for GET /api/v1/threads/{source}/{threadId}. */
export const threadHandlers = {
  ok: http.get(THREAD, () => HttpResponse.json(threadFixture)),
  long: http.get(THREAD, () => HttpResponse.json(longThreadFixture)),
  missing: http.get(THREAD, () =>
    HttpResponse.json(
      { title: 'Not Found', status: 404, detail: 'no such thread' },
      { status: 404, headers: { 'Content-Type': 'application/problem+json' } }
    )
  ),
  down: http.get(THREAD, () => new HttpResponse(null, { status: 502 })),
  pending: http.get(THREAD, async () => {
    await delay('infinite');
    return HttpResponse.json(threadFixture);
  }),
};
