import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { resetPlanSeats as seats, seatFixture } from '@/test-utils/handlers';
import { formatDateTime } from '@/lib/format';
import { NOW_MS } from '@/test-utils/time';
import { ResetSteps } from './ResetSteps';

const HOUR = 3_600_000;

describe('ResetSteps', () => {
  it('lists the steps in order, dated, with the one under way marked', () => {
    render(<ResetSteps account={seats.nextWindow} now={NOW_MS} />);

    const steps = within(screen.getByRole('region', { name: 'What happens next' })).getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
    expect(steps[0]).toHaveTextContent(`Week resets on its own${formatDateTime(NOW_MS + 69 * 60_000)}, in 69m`);
    expect(steps[2]).not.toHaveAttribute('aria-current');
    expect(steps[2]).toHaveTextContent(`Full reset spentby ${formatDateTime(NOW_MS + 32 * HOUR)}, in 1d 8h`);
  });

  it('dates a spent reset in the past, and calls out an old plan', () => {
    const { rerender } = render(<ResetSteps account={seats.spent} now={NOW_MS} />);
    expect(screen.getByText(`${formatDateTime(NOW_MS - 12 * 60_000)}, 12m ago`)).toBeInTheDocument();

    rerender(<ResetSteps account={seats.old} now={NOW_MS} />);
    expect(screen.getByText(/plan 22m old/)).toHaveClass('text-warn');
  });

  it('is not there when the gateway plans nothing', () => {
    render(<ResetSteps account={seatFixture} now={NOW_MS} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
