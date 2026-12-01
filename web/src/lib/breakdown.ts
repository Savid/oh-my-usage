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
// The first four stay apart for colour-blind readers; then a rainbow, starting
// again past the last, so as many sessions as are at once each wear a colour.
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
  {
    icon: 'text-series-5',
    fill: 'fill-series-5',
    track: 'fill-raised',
    line: 'stroke-series-5',
    glow: 'text-series-5',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-6',
    fill: 'fill-series-6',
    track: 'fill-raised',
    line: 'stroke-series-6',
    glow: 'text-series-6',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-7',
    fill: 'fill-series-7',
    track: 'fill-raised',
    line: 'stroke-series-7',
    glow: 'text-series-7',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-8',
    fill: 'fill-series-8',
    track: 'fill-raised',
    line: 'stroke-series-8',
    glow: 'text-series-8',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-9',
    fill: 'fill-series-9',
    track: 'fill-raised',
    line: 'stroke-series-9',
    glow: 'text-series-9',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-10',
    fill: 'fill-series-10',
    track: 'fill-raised',
    line: 'stroke-series-10',
    glow: 'text-series-10',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-11',
    fill: 'fill-series-11',
    track: 'fill-raised',
    line: 'stroke-series-11',
    glow: 'text-series-11',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-12',
    fill: 'fill-series-12',
    track: 'fill-raised',
    line: 'stroke-series-12',
    glow: 'text-series-12',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-13',
    fill: 'fill-series-13',
    track: 'fill-raised',
    line: 'stroke-series-13',
    glow: 'text-series-13',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-14',
    fill: 'fill-series-14',
    track: 'fill-raised',
    line: 'stroke-series-14',
    glow: 'text-series-14',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-15',
    fill: 'fill-series-15',
    track: 'fill-raised',
    line: 'stroke-series-15',
    glow: 'text-series-15',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-16',
    fill: 'fill-series-16',
    track: 'fill-raised',
    line: 'stroke-series-16',
    glow: 'text-series-16',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-17',
    fill: 'fill-series-17',
    track: 'fill-raised',
    line: 'stroke-series-17',
    glow: 'text-series-17',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-18',
    fill: 'fill-series-18',
    track: 'fill-raised',
    line: 'stroke-series-18',
    glow: 'text-series-18',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-19',
    fill: 'fill-series-19',
    track: 'fill-raised',
    line: 'stroke-series-19',
    glow: 'text-series-19',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-20',
    fill: 'fill-series-20',
    track: 'fill-raised',
    line: 'stroke-series-20',
    glow: 'text-series-20',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-21',
    fill: 'fill-series-21',
    track: 'fill-raised',
    line: 'stroke-series-21',
    glow: 'text-series-21',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-22',
    fill: 'fill-series-22',
    track: 'fill-raised',
    line: 'stroke-series-22',
    glow: 'text-series-22',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-23',
    fill: 'fill-series-23',
    track: 'fill-raised',
    line: 'stroke-series-23',
    glow: 'text-series-23',
    glowOpacity: 0.35,
  },
  {
    icon: 'text-series-24',
    fill: 'fill-series-24',
    track: 'fill-raised',
    line: 'stroke-series-24',
    glow: 'text-series-24',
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

/** How many groups the charts ask to draw on their own: every session at once, near enough. */
export const DRAWN_GROUPS = 48;

/** Where a group's colour falls in the series, from its key alone, so it wears the same one in every view. */
function colourOf(key: BreakdownKey): number {
  let hash = 2166136261;
  for (const char of JSON.stringify(key)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % SERIES_TONES.length;
}

/**
 * Each group's colour, costliest first: its own, or, when one before it
 * already wears that, the next free one, so no two drawn together look alike
 * until every colour is taken.
 */
function colours(keys: readonly BreakdownKey[]): number[] {
  const taken = new Set<number>();
  return keys.map(key => {
    let colour = colourOf(key);
    while (taken.has(colour) && taken.size < SERIES_TONES.length) colour = (colour + 1) % SERIES_TONES.length;
    taken.add(colour);
    return colour;
  });
}

/**
 * A group of a breakdown, as the charts show it: keyed by its place, coloured
 * by `colour` (its place, unless given), or the rest added up, in grey.
 */
export function chartGroup(key: BreakdownKey, by: GroupBy, index: number, other = false, colour = index): ChartGroup {
  if (other) return { key: 'other', name: 'Other', detail: 'the rest', tone: OTHER_TONE, other: true };
  const { name, detail } = groupName(key, by);
  return {
    key: `group-${index}`,
    name,
    detail,
    tone: SERIES_TONES[colour % SERIES_TONES.length] ?? OTHER_TONE,
    session: key.sessionId && key.source ? { source: key.source, sessionId: key.sessionId } : undefined,
  };
}

/** A breakdown of the request log, as a series by group the charts can draw. */
export function breakdownSeries(data: Breakdown, by: GroupBy): GroupedSeries {
  const hues = colours(data.groups.map(group => group.key));
  const groups = data.groups.map((group, index) => chartGroup(group.key, by, index, group.other, hues[index]));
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
