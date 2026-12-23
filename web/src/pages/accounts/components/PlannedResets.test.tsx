import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { resetPlanSeats as seats, seatFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { PlannedResets } from './PlannedResets';

describe('PlannedResets', () => {
  it('lists each planned reset, the soonest first, leading to its account', () => {
    render(<PlannedResets accounts={[seatFixture, seats.filling, seats.due]} now={NOW_MS} />);

    const rows = within(screen.getByRole('region', { name: 'Planned resets' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('about now');
    expect(within(rows[0]!).getByRole('link', { name: 'hedy@example.com' })).toHaveAttribute(
      'href',
      `/accounts/${seats.due.id}`
    );
    expect(rows[1]).toHaveTextContent('Priority in 12h, to fill and spend its full reset');
  });

  it('calls out an old plan, and is not there without one', () => {
    const { rerender } = render(<PlannedResets accounts={[seats.old]} now={NOW_MS} />);
    expect(screen.getByText(/plan 22m old/)).toHaveClass('text-warn');

    rerender(<PlannedResets accounts={[seatFixture, seats.spent]} now={NOW_MS} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
