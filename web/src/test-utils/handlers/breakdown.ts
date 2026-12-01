import { delay, http, HttpResponse } from 'msw';
import type { Breakdown, BreakdownKey, BreakdownSeries, TrafficCounts } from '@/api';
import { at as atNow } from '@/test-utils/time';

type By = 'session' | 'client';
type Range = 'live' | 'hour' | 'day' | 'week';

const STEPS: Record<Range, { seconds: number; steps: number }> = {
  live: { seconds: 5, steps: 120 },
  hour: { seconds: 60, steps: 60 },
  day: { seconds: 900, steps: 96 },
  week: { seconds: 3600, steps: 168 },
};

/** The groups a gateway in use sees, the busiest first: Amp threads, a Claude Code session, Codex, and a quiet tail. */
const SESSIONS: readonly { key: BreakdownKey; weight: number; phase: number }[] = [
  { key: { source: 'amp', sessionId: 'T-01a22ffc-571c-7628-8229-fd8109e1a25f' }, weight: 1, phase: 0 },
  { key: { source: 'amp', sessionId: 'T-01a2300a-e980-766e-9dad-8d2f52c11d1c' }, weight: 0.62, phase: 11 },
  { key: { source: 'claude-code', sessionId: '8f4c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b' }, weight: 0.38, phase: 23 },
  { key: { source: 'codex', sessionId: '0199a1b2-7c3d-7e4f-9a8b-1c2d3e4f5a6b' }, weight: 0.21, phase: 37 },
  { key: { source: 'amp', sessionId: 'T-01a21d8b-4fd5-772a-b94a-52a7814b5b2f' }, weight: 0.12, phase: 5 },
  { key: {}, weight: 0.08, phase: 17 },
  { key: { source: 'amp', sessionId: 'T-01a21844-90f0-7406-9bec-d60b39b86e44' }, weight: 0.05, phase: 29 },
];

const CLIENTS: readonly { key: BreakdownKey; weight: number; phase: number }[] = [
  { key: { installId: 'key:amp', app: 'amp', hostname: 'omp-key-proxy' }, weight: 1, phase: 0 },
  { key: { installId: 'install-2', app: 'claude-code', hostname: 'laptop' }, weight: 0.3, phase: 13 },
  { key: { installId: 'install-3', app: 'codex', hostname: 'workstation' }, weight: 0.16, phase: 31 },
];

/** A group's wave of traffic over the steps: a swell with bursts, quiet now and then, fading on the last (filling) step. */
function wave(steps: number, weight: number, phase: number): number[] {
  return Array.from({ length: steps }, (_, step) => {
    if ((step + phase) % 9 === 0) return 0;
    const swell = 0.55 + 0.45 * Math.sin((step + phase) / 7) + 0.2 * Math.sin((step + phase) / 2.1);
    const burst = (step + phase) % 13 === 0 ? 2.4 : 1;
    const value = Math.max(0, weight * swell * burst);
    return step === steps - 1 ? value * 0.2 : value;
  });
}

/** A series and its total from a wave, a step's worth of work at full weight being a long agent turn or two. */
function seriesOf(shape: number[], perStep: number): { series: BreakdownSeries; counts: TrafficCounts } {
  const series: BreakdownSeries = {
    requests: shape.map(v => Math.round(v * 2 * perStep)),
    inputTokens: shape.map(v => Math.round(v * 40 * perStep)),
    outputTokens: shape.map(v => Math.round(v * 1800 * perStep)),
    cacheReadTokens: shape.map(v => Math.round(v * 420_000 * perStep)),
    cacheWriteTokens: shape.map(v => Math.round(v * 9000 * perStep)),
    costUsd: shape.map(v => Math.round(v * 0.32 * perStep * 100) / 100),
  };
  const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
  return {
    series,
    counts: {
      requests: sum(series.requests),
      inputTokens: sum(series.inputTokens),
      outputTokens: sum(series.outputTokens),
      cacheReadTokens: sum(series.cacheReadTokens),
      cacheWriteTokens: sum(series.cacheWriteTokens),
      costUsd: Math.round(sum(series.costUsd) * 100) / 100,
    },
  };
}

/**
 * A breakdown as the daemon answers it, against `at` (NOW_MS in tests, the
 * real clock in a showcase): the four busiest groups each with their series,
 * the rest added up as Other, and every group listed.
 */
export function buildBreakdown(by: By, range: Range, at: (ms: number) => string = atNow): Breakdown {
  const { seconds, steps } = STEPS[range];
  const perStep = seconds / 60;
  const shapes = (by === 'session' ? SESSIONS : CLIENTS).map(group => ({
    key: group.key,
    shape: wave(steps, group.weight, group.phase),
  }));
  const groups = shapes.map(({ key, shape }) => ({ key, ...seriesOf(shape, perStep) }));
  const rest = shapes.slice(4);
  const now = Date.parse(at(0));
  const start = new Date(now - (now % (seconds * 1000)) - (steps - 1) * seconds * 1000).toISOString();
  const restShape = Array.from({ length: steps }, (_, step) =>
    rest.reduce((sum, { shape }) => sum + (shape[step] ?? 0), 0)
  );

  return {
    available: true,
    start,
    stepSeconds: seconds,
    steps,
    groups: [
      ...groups.slice(0, 4).map(group => ({ other: false, ...group })),
      ...(rest.length === 0 ? [] : [{ other: true, key: {}, ...seriesOf(restShape, perStep) }]),
    ],
    rows: groups.map(group => ({ key: group.key, counts: group.counts })),
  };
}

const BREAKDOWN = '/api/v1/breakdown';

function query(request: Request): { by: By; range: Range } {
  const params = new URL(request.url).searchParams;
  return { by: params.get('by') === 'client' ? 'client' : 'session', range: (params.get('range') as Range) ?? 'live' };
}

/** MSW handlers for GET /api/v1/breakdown. */
export const breakdownHandlers = {
  ok: http.get(BREAKDOWN, ({ request }) => {
    const { by, range } = query(request);
    return HttpResponse.json(buildBreakdown(by, range));
  }),
  /** A stock gateway: no request log. */
  unavailable: http.get(BREAKDOWN, ({ request }) => {
    const { range } = query(request);
    return HttpResponse.json({ ...buildBreakdown('session', range), available: false, groups: [], rows: [] });
  }),
  down: http.get(BREAKDOWN, () => new HttpResponse(null, { status: 502 })),
  pending: http.get(BREAKDOWN, async () => {
    await delay('infinite');
    return HttpResponse.json(buildBreakdown('session', 'live'));
  }),
};

/** Handlers for a showcase, against the real clock. */
export function showcaseBreakdownHandler(at: (ms: number) => string): ReturnType<typeof http.get> {
  return http.get(BREAKDOWN, ({ request }) => {
    const { by, range } = query(request);
    return HttpResponse.json(buildBreakdown(by, range, at));
  });
}
