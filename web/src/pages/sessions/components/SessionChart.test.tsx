import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test-utils';
import { longSessionFixture } from '@/test-utils/handlers';
import { SessionChart } from './SessionChart';

const requests = longSessionFixture.requests;

describe('SessionChart', () => {
  it('draws a bar a request, the misses written in the warning colour and each restart marked', () => {
    render(<SessionChart requests={requests} label="Context" />);

    expect(screen.getByRole('img', { name: 'Context' })).toBeInTheDocument();
    const bars = document.querySelectorAll('[data-request]');
    expect(bars).toHaveLength(140);
    expect([...bars].filter(bar => bar.hasAttribute('data-miss')).map(bar => bar.getAttribute('data-request'))).toEqual(
      ['47', '95', '120']
    );
    expect(screen.getAllByTestId('restart')).toHaveLength(2);
    // The readout rests on the newest request until the pointer picks another.
    expect(screen.getByText(/^Latest #140/)).toBeInTheDocument();
    expect(screen.getByText('Cache write')).toBeInTheDocument();
  });

  it('reads out the request under the pointer, and says how it missed', () => {
    render(<SessionChart requests={requests} label="Context" />);

    const plot = screen.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1400, 200));
    // Request 121 of 140, the second restart.
    fireEvent.pointerMove(plot, { clientX: 1205 });

    expect(screen.getByText(/^At #121/)).toBeInTheDocument();
    expect(screen.getByText('started over')).toBeInTheDocument();
    expect(screen.getByTestId('highlight')).toBeInTheDocument();

    fireEvent.pointerLeave(plot);
    expect(screen.getByText(/^Latest #140/)).toBeInTheDocument();
  });

  it('draws the cost of each request, or the cost so far', () => {
    const { rerender } = render(<SessionChart requests={requests} metric="cost" label="Cost" />);
    expect(document.querySelectorAll('[data-request]')).toHaveLength(140);
    expect(screen.getByText('this request')).toBeInTheDocument();

    rerender(<SessionChart requests={requests} metric="spent" label="Spent" />);
    // A line, with a dot at each miss.
    expect(document.querySelectorAll('[data-request]')).toHaveLength(3);
    expect(screen.getByText('so far')).toBeInTheDocument();
  });

  it('says when there is nothing to draw', () => {
    render(<SessionChart requests={[]} label="Context" />);

    expect(screen.getByText('No request of this session is stored.')).toBeInTheDocument();
  });
});
