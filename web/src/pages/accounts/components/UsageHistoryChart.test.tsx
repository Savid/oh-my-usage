import { describe, expect, it, vi } from 'vitest';
import type { UsageSample } from '@/api';
import { fireEvent, render, screen, within } from '@/test-utils';
import { historyFixture, seatFixture } from '@/test-utils/handlers';
import { at } from '@/test-utils/time';
import { UsageHistoryChart } from './UsageHistoryChart';

const HOUR = 3_600_000;

function sample(limitId: string, hours: number, usedFraction: number): UsageSample {
  return { at: at(hours * HOUR), limitId, label: limitId, usedFraction };
}

/** Points at the chart, 400 pixels wide from 100, and reads the card beside the line: each window and its share. */
function pointAt(clientX: number): string[] {
  const plot = screen.getByTestId('plot');
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 200));
  fireEvent.pointerMove(plot, { clientX });
  return [...document.body.querySelectorAll('section[aria-hidden="true"] li')].map(line => line.textContent ?? '');
}

/** The right edge of the chart: the latest values. */
const LATEST = 499;

describe('UsageHistoryChart', () => {
  it('draws a line per limit and reads out the latest values', () => {
    const { container } = render(<UsageHistoryChart samples={historyFixture.samples} />);

    expect(screen.getByRole('img', { name: 'Used share of each limit over time' })).toBeInTheDocument();
    expect(container.querySelectorAll('path')).toHaveLength(2);
    expect(screen.getByText(/^Latest /)).toBeInTheDocument();
    // No legend over the chart: pointing at it names each line in a card.
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(pointAt(LATEST)).toEqual(['Claude 7 Day76%', 'Claude 7 Day (Fable)92%']);
  });

  it("draws the main window first in its provider's colour, with a glow, each line named shortly", () => {
    const { container } = render(
      <UsageHistoryChart
        samples={historyFixture.samples}
        provider={seatFixture.provider}
        limits={seatFixture.limits}
        heading={<h2>Quota used</h2>}
      />
    );

    expect(screen.getByRole('heading', { name: 'Quota used' })).toBeInTheDocument();
    expect(pointAt(LATEST)).toEqual(['7 Day76%', '7 Day Fable92%']);
    // A glow and a line for the main window, a line for the other.
    expect(container.querySelectorAll('path')).toHaveLength(3);
    expect(container.querySelector('path.stroke-anthropic')).toBeInTheDocument();
    expect(container.querySelector('path.stroke-series-2')).toBeInTheDocument();
  });

  it('reads out the values under the pointer and goes back to the latest', () => {
    render(<UsageHistoryChart samples={[sample('7d', -4, 0.1), sample('7d', -2, 0.3), sample('7d', 0, 0.5)]} />);

    const plot = screen.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 200));

    // A little past the middle sample, which holds until the next one.
    fireEvent.pointerMove(plot, { clientX: 320 });

    expect(screen.getByText(/^At /)).toBeInTheDocument();
    expect(pointAt(320)).toEqual(['7d30%']);
    expect(screen.getByTestId('crosshair')).toBeInTheDocument();
    expect(screen.getAllByTestId('hover-dot')).toHaveLength(1);

    fireEvent.pointerLeave(plot);

    expect(screen.getByText(/^Latest /)).toBeInTheDocument();
    expect(screen.queryByTestId('crosshair')).not.toBeInTheDocument();
    expect(screen.queryByText('click to pin')).not.toBeInTheDocument();
  });

  it('pins the moment clicked, its card holding as the pointer moves on, until released', () => {
    render(<UsageHistoryChart samples={[sample('7d', -4, 0.1), sample('7d', -2, 0.3), sample('7d', 0, 0.5)]} />);
    const plot = screen.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 200));

    // Pointing, a card beside the line only shows; a click pins it.
    fireEvent.pointerMove(plot, { clientX: 320 });
    expect(screen.getByText('click to pin')).toBeInTheDocument();
    fireEvent.click(plot, { clientX: 320 });
    fireEvent.pointerMove(plot, { clientX: 480 });
    fireEvent.pointerLeave(plot);

    const card = within(screen.getByRole('region', { name: /^Pinned at / }));
    expect(card.getByText('30%')).toBeInTheDocument();
    expect(screen.getByTestId('crosshair')).toHaveClass('stroke-accent');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();
    fireEvent.click(plot, { clientX: 320 });
    fireEvent.click(
      within(screen.getByRole('region', { name: /^Pinned at / })).getByRole('button', { name: 'Release' })
    );
    expect(screen.queryByTestId('crosshair')).not.toBeInTheDocument();
  });

  it('lists every value in a table', () => {
    render(<UsageHistoryChart samples={[sample('7d', -2, 0.1), sample('5h', -1, 0.4), sample('7d', 0, 0.2)]} />);

    const rows = within(screen.getByRole('table', { hidden: true })).getAllByRole('row', { hidden: true });
    // A header and one row per moment; a limit with no sample yet is blank.
    expect(rows).toHaveLength(4);
    expect(
      within(rows[1]!)
        .getAllByRole('cell', { hidden: true })
        .map(cell => cell.textContent)
    ).toEqual(['10%', '']);
    expect(
      within(rows[3]!)
        .getAllByRole('cell', { hidden: true })
        .map(cell => cell.textContent)
    ).toEqual(['20%', '40%']);
  });

  it('draws at most three limits and says so', () => {
    const { container } = render(
      <UsageHistoryChart samples={['a', 'b', 'c', 'd'].map((id, index) => sample(id, -1, index / 10))} />
    );

    expect(container.querySelectorAll('path')).toHaveLength(3);
    expect(screen.getByText('Showing the first 3 of 4 limits.')).toBeInTheDocument();
  });

  it('reads out overage as it is, with the line stopped at the top', () => {
    const { container } = render(<UsageHistoryChart samples={[sample('7d', -1, 0.9), sample('7d', 0, 1.3)]} />);

    expect(pointAt(LATEST)).toEqual(['7d130%']);
    expect(container.querySelector('path')?.getAttribute('d')).toMatch(/ 12\.0$/);
  });

  it('draws a single sample', () => {
    const { container } = render(<UsageHistoryChart samples={[sample('7d', 0, 0.4)]} />);

    expect(container.querySelectorAll('circle')).toHaveLength(1);
    expect(pointAt(LATEST)).toEqual(['7d40%']);
  });

  it('says when nothing is recorded', () => {
    render(<UsageHistoryChart samples={[]} />);

    expect(screen.getByText('No usage has been recorded in this period yet.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
