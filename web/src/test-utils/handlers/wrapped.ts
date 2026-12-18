import { delay, http, HttpResponse } from 'msw';
import type { Wrapped, TrafficCounts } from '@/api';
import { NOW_MS } from '@/test-utils/time';

const path = '/api/v1/wrapped';
function counts(requests: number): TrafficCounts {
  return {
    requests,
    inputTokens: requests * 1000,
    outputTokens: requests * 825,
    cacheReadTokens: requests * 9200,
    cacheWriteTokens: requests * 1300,
    costUsd: requests * 0.25,
  };
}
export const wrappedFixture: Wrapped = {
  year: new Date(NOW_MS).getUTCFullYear(),
  counts: counts(1200),
  days: Array.from({ length: 365 }, (_, i) => ([0, 25, 26, 27].includes(i) ? 300 : 0)),
  hours: Array.from({ length: 24 }, (_, i) => (i === 21 ? 740 : i === 9 ? 460 : 0)),
  models: [
    { name: 'claude-opus-5', counts: counts(850) },
    { name: 'gpt-5', counts: counts(350) },
  ],
  providers: [
    { name: 'anthropic', counts: counts(850) },
    { name: 'openai-codex', counts: counts(350) },
  ],
  clients: [{ name: 'key:private-client', counts: counts(1200) }],
  sessions: 51,
  longest: 172,
  peakContext: 176409,
  toolCalls: 520,
};
export const wrappedHandlers = {
  ok: http.get(path, () => HttpResponse.json(wrappedFixture)),
  empty: http.get(path, () => HttpResponse.json({ ...wrappedFixture, counts: counts(0) })),
  down: http.get(path, () => new HttpResponse(null, { status: 502 })),
  pending: http.get(path, async () => {
    await delay('infinite');
    return HttpResponse.json(wrappedFixture);
  }),
};
