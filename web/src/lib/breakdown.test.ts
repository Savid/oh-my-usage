import { describe, expect, it } from 'vitest';
import { buildBreakdown, trafficFixture } from '@/test-utils/handlers';
import {
  breakdownSeries,
  chartGroup,
  groupName,
  isGroupBy,
  lastSteps,
  onlyGroup,
  providerSeries,
  toneLookup,
} from './breakdown';

describe('breakdown', () => {
  it('knows its groupings', () => {
    expect(isGroupBy('session')).toBe(true);
    expect(isGroupBy('provider')).toBe(true);
    expect(isGroupBy('model')).toBe(false);
  });

  it('names a session by its short id and client, a client by its host and app', () => {
    expect(groupName({ source: 'amp', sessionId: 'T-01a22ffc-571c-7628-8229-fd8109e1a25f' }, 'session')).toEqual({
      name: 'T-01a22ffc-571c…',
      detail: 'Amp',
    });
    expect(groupName({}, 'session')).toEqual({ name: 'No session' });
    expect(groupName({ installId: 'key:amp', app: 'amp', hostname: 'omp-key-proxy' }, 'client')).toEqual({
      name: 'omp-key-proxy',
      detail: 'amp',
    });
    expect(groupName({ installId: 'install-9' }, 'client').name).toBe('install-9');
  });

  it('colours the top four in the series colours and the rest in grey, and links a session', () => {
    const first = chartGroup({ source: 'amp', sessionId: 'T-1' }, 'session', 0);
    expect(first.tone.line).toBe('stroke-series-1');
    expect(first.session).toEqual({ source: 'amp', sessionId: 'T-1' });
    expect(chartGroup({ source: 'amp', sessionId: 'T-4' }, 'session', 3).tone.line).toBe('stroke-series-4');
    expect(chartGroup({}, 'session', 4, true)).toMatchObject({ key: 'other', name: 'Other', other: true });
    expect(chartGroup({}, 'session', 0).session).toBeUndefined();
  });

  it('turns a breakdown into a series the charts draw, keyed by group', () => {
    const data = buildBreakdown('session', 'hour');
    const grouped = breakdownSeries(data, 'session');

    expect(grouped.series.steps).toBe(60);
    expect(grouped.series.providers.map(entry => entry.provider)).toEqual([
      'group-0',
      'group-1',
      'group-2',
      'group-3',
      'other',
    ]);
    expect(grouped.series.providers[0]!.costUsd).toEqual(data.groups[0]!.series.costUsd);
    expect(toneLookup(grouped.groups)('group-2').icon).toBe(grouped.groups[2]!.tone.icon);
    // A key it does not know is a provider's.
    expect(toneLookup(grouped.groups)('anthropic').icon).toBe('text-anthropic');
  });

  it('draws the broker series by provider, and the day out of the week', () => {
    const grouped = providerSeries(trafficFixture.hours);
    expect(grouped.groups[0]).toMatchObject({ key: 'anthropic', name: 'Anthropic', provider: 'anthropic' });

    const day = lastSteps(trafficFixture.hours, 24);
    expect(day.steps).toBe(24);
    expect(Date.parse(day.start)).toBe(Date.parse(trafficFixture.hours.start) + 144 * 3600_000);
    expect(day.providers[0]!.costUsd).toEqual(trafficFixture.hours.providers[0]!.costUsd.slice(144));
  });

  it('draws one group alone, and all when the key is none or unknown', () => {
    const grouped = breakdownSeries(buildBreakdown('session', 'live'), 'session');

    const alone = onlyGroup(grouped, 'group-1');
    expect(alone.series.providers.map(entry => entry.provider)).toEqual(['group-1']);
    expect(alone.groups).toHaveLength(1);
    expect(onlyGroup(grouped, undefined)).toBe(grouped);
    expect(onlyGroup(grouped, 'gone')).toBe(grouped);
  });

  it('colours a session by who it is, the same in every view, and no two drawn together alike', () => {
    const colourOf = (data: ReturnType<typeof buildBreakdown>, sessionId: string): string | undefined => {
      const grouped = breakdownSeries(data, 'session');
      const index = data.groups.findIndex(group => group.key.sessionId === sessionId);
      return grouped.groups[index]?.tone.icon;
    };
    const live = buildBreakdown('session', 'live', undefined, 48);
    const week = buildBreakdown('session', 'week', undefined, 48);
    for (const group of live.groups.filter(entry => entry.key.sessionId)) {
      expect(colourOf(week, group.key.sessionId!)).toBe(colourOf(live, group.key.sessionId!));
    }

    const icons = breakdownSeries(live, 'session').groups.map(group => group.tone.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
