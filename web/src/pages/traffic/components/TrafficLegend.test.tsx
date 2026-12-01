import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import { breakdownSeries, chartGroup } from '@/lib/breakdown';
import { buildBreakdown } from '@/test-utils/handlers';
import { TrafficLegend } from './TrafficLegend';
import type { LegendRow } from './TrafficLegend.types';

const data = buildBreakdown('session', 'hour');
const { groups } = breakdownSeries(data, 'session');
const rows: LegendRow[] = data.rows.map((row, index) => ({
  group: index < 4 ? groups[index]! : { ...chartGroup(row.key, 'session', 0), key: `row-${index}` },
  counts: row.counts,
  drawn: index < 4,
}));

describe('TrafficLegend', () => {
  it('lists each group, costliest first, its share of the cost, and leads a session to its page', () => {
    render(<TrafficLegend rows={rows} noun="Session" onIsolate={() => {}} />);

    const lines = within(screen.getByRole('table')).getAllByRole('row');
    expect(lines).toHaveLength(rows.length + 1);
    expect(
      within(lines[0]!)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Session', 'Requests', 'In', 'Out', 'Cached', 'API value']);
    expect(within(lines[1]!).getByRole('link', { name: 'Open session T-01a22ffc-571c…' })).toBeInTheDocument();
    // The requests that named no session have no page.
    const none = lines.find(line => line.textContent?.includes('No session'))!;
    expect(within(none).queryByRole('link')).not.toBeInTheDocument();
  });

  it('picks a drawn group to show alone, and again to show all; one past the top is not picked', () => {
    const onIsolate = vi.fn();
    const { rerender } = render(<TrafficLegend rows={rows} noun="Session" onIsolate={onIsolate} />);

    fireEvent.click(screen.getAllByRole('button')[0]!);
    expect(onIsolate).toHaveBeenLastCalledWith(groups[0]!.key);
    // The fifth and later are part of Other: named, but not buttons.
    expect(screen.getAllByRole('button')).toHaveLength(4);

    rerender(<TrafficLegend rows={rows} noun="Session" isolated={groups[0]!.key} onIsolate={onIsolate} />);
    expect(screen.getByText('Drawing one alone: pick it again to draw them all.')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button')[0]!);
    expect(onIsolate).toHaveBeenLastCalledWith(undefined);
  });

  it('says when nothing passed', () => {
    render(<TrafficLegend rows={[]} noun="Session" onIsolate={() => {}} />);

    expect(screen.getByText('Nothing passed in this stretch.')).toBeInTheDocument();
  });
});
