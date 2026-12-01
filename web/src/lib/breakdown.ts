import type { Breakdown, BreakdownKey, BreakdownRow, TrafficCounts, TrafficSeries } from '@/api';
import { providerName } from './accounts';
import { providerTone, type ProviderTone } from './providerTones';
import { sessionSourceName, shortSessionId } from './sessions';

/** What the traffic is broken down by: the session a client named, the client that sent it, or the provider. */
export type GroupBy = 'session' | 'client' | 'provider';

/** Each grouping, as the switch names it, in the order it offers them. */
export const GROUP_BYS: readonly { id: GroupBy; name: string }[] = [
  { id: 'session', name: 'Sessions' },
  { id: 'client', name: 'Clients' },
  { id: 'provider', name: 'Providers' },
];

/** Whether a value names a grouping, as a link's search may. */
export function isGroupBy(value: unknown): value is GroupBy {
  return GROUP_BYS.some(entry => entry.id === value);
}

/** One group a chart draws: who it is, and how it is named and coloured. */
export interface ChartGroup {
  /** Its entry's `provider` field in the series: the provider itself, or a key of the breakdown's own. */
  key: string;
  name: string;
  /** A few words more: the client that named a session, a client's application. */
  detail?: string;
  tone: ProviderTone;
  /** A provider's group, drawn with the provider's mark. */
  provider?: string;
  /** A session's group, which leads to the session's page. */
  session?: { source: string; sessionId: string };
  /** The groups past the top added up. */
  other?: boolean;
}

/** A series by group, ready for the charts, and how each of its groups is shown. */
export interface GroupedSeries {
  series: TrafficSeries;
  groups: readonly ChartGroup[];
}

// Written out in full: Tailwind compiles only the class names it can read here.
// A series colour has no track of its own, so its glow is the colour, drawn faint.
const SERIES_TONES: readonly ProviderTone[] = [
  {
    icon: 'text-series-1',
    fill: 'fill-series-1',
    track: 'fill-raised',
    line: 'stroke-series-1',
    glow: 'text-series-1',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-2',
    fill: 'fill-series-2',
    track: 'fill-raised',
    line: 'stroke-series-2',
    glow: 'text-series-2',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-3',
    fill: 'fill-series-3',
    track: 'fill-raised',
    line: 'stroke-series-3',
    glow: 'text-series-3',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-4',
    fill: 'fill-series-4',
    track: 'fill-raised',
    line: 'stroke-series-4',
    glow: 'text-series-4',
    glowOpacity: 0.35,
  },
];

/** The rest added up: grey, so it reads as the remainder and never as one of the named. */
const OTHER_TONE: ProviderTone = {
  icon: 'text-muted',
  fill: 'fill-mono',
  track: 'fill-raised',
  line: 'stroke-border-strong',
  glow: 'text-mono',
  glowOpacity: 0.2,
};

/** How a breakdown names a group: a session by its short id, a client by its host. */
export function groupName(key: BreakdownKey, by: GroupBy): { name: string; detail?: string } {
  if (by === 'client') {
    return { name: key.hostname || key.installId || 'unknown client', detail: key.app || undefined };
  }
  if (!key.sessionId) return { name: 'No session' };
  return { name: shortSessionId(key.sessionId), detail: sessionSourceName(key.source ?? '') };
}

/** A group of a breakdown, as the charts show it. */
export function chartGroup(key: BreakdownKey, by: GroupBy, index: number, other = false): ChartGroup {
  if (other) return { key: 'other', name: 'Other', detail: 'the rest', tone: OTHER_TONE, other: true };
  const { name, detail } = groupName(key, by);
  return {
    key: `group-${index}`,
    name,
    detail,
    tone: SERIES_TONES[index % SERIES_TONES.length] ?? OTHER_TONE,
    session: key.sessionId && key.source ? { source: key.source, sessionId: key.sessionId } : undefined,
  };
}

/** A breakdown of the request log, as a series by group the charts can draw. */
export function breakdownSeries(data: Breakdown, by: GroupBy): GroupedSeries {
  const groups = data.groups.map((group, index) => chartGroup(group.key, by, index, group.other));
  return {
    series: {
      start: data.start,
      stepSeconds: data.stepSeconds,
      steps: data.steps,
      providers: data.groups.map((group, index) => ({ provider: groups[index]!.key, ...group.series })),
    },
    groups,
  };
}

/** The broker's series by provider, as a series by group. */
export function providerSeries(series: TrafficSeries): GroupedSeries {
  return {
    series,
    groups: series.providers.map(entry => ({
      key: entry.provider,
      name: providerName(entry.provider),
      tone: providerTone(entry.provider),
      provider: entry.provider,
    })),
  };
}

/** The last `count` steps of a series: the day out of the week by hour. */
export function lastSteps(series: TrafficSeries, count: number): TrafficSeries {
  const skip = Math.max(0, series.steps - count);
  return {
    start: new Date(Date.parse(series.start) + skip * series.stepSeconds * 1000).toISOString(),
    stepSeconds: series.stepSeconds,
    steps: series.steps - skip,
    providers: series.providers.map(entry => ({
      provider: entry.provider,
      requests: entry.requests.slice(skip),
      inputTokens: entry.inputTokens.slice(skip),
      outputTokens: entry.outputTokens.slice(skip),
      cacheReadTokens: entry.cacheReadTokens.slice(skip),
      cacheWriteTokens: entry.cacheWriteTokens.slice(skip),
      costUsd: entry.costUsd.slice(skip),
    })),
  };
}

/** One group of a series alone, as when a row of its legend is picked. */
export function onlyGroup(grouped: GroupedSeries, key: string | undefined): GroupedSeries {
  if (key === undefined || !grouped.groups.some(group => group.key === key)) return grouped;
  return {
    series: { ...grouped.series, providers: grouped.series.providers.filter(entry => entry.provider === key) },
    groups: grouped.groups.filter(group => group.key === key),
  };
}

/** How each key of a series is coloured, for the charts. */
export function toneLookup(groups: readonly ChartGroup[]): (key: string) => ProviderTone {
  const byKey = new Map(groups.map(group => [group.key, group.tone]));
  return key => byKey.get(key) ?? providerTone(key);
}

/** A row of a breakdown as the chart colours it. */
export interface RowGroup {
  group: ChartGroup;
  counts: TrafficCounts;
  /** Whether the chart draws it on its own, in its colour; the rest are drawn as Other, in grey. */
  drawn: boolean;
}

/**
 * Rows of groups, each matched to the group the chart draws it as: one of the
 * top in its colour, keyed as the chart keys it, or any other keyed by itself.
 * Other has no key of its own, like the requests that named no session, so it
 * never matches a row.
 */
export function rowGroups(
  rows: readonly BreakdownRow[],
  data: Breakdown,
  grouped: GroupedSeries,
  by: GroupBy
): RowGroup[] {
  const drawnKeys = data.groups.map(group => (group.other ? undefined : JSON.stringify(group.key)));
  return rows.map(row => {
    const index = drawnKeys.indexOf(JSON.stringify(row.key));
    const group = index === -1 ? undefined : grouped.groups[index];
    return group
      ? { group, counts: row.counts, drawn: true }
      : { group: { ...chartGroup(row.key, by, 0), key: JSON.stringify(row.key) }, counts: row.counts, drawn: false };
  });
}
