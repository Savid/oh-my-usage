import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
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
    expect(screen.getByTestId('reading')).toHaveTextContent(/^Latest #140/);
    expect(screen.getByText('Cache write')).toBeInTheDocument();
  });

  it('reads out the request under the pointer, and says how it missed', () => {
    render(<SessionChart requests={requests} label="Context" />);

    const plot = screen.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1400, 200));
    // Request 121 of 140, the second restart.
    fireEvent.pointerMove(plot, { clientX: 1205 });

    const figure = within(screen.getByRole('figure'));
    expect(figure.getByTestId('reading')).toHaveTextContent(/^At #121/);
    expect(figure.getByText('started over')).toBeInTheDocument();
    expect(screen.getByTestId('highlight')).toBeInTheDocument();
    // Beside the bar, a card breaks it down, only to look at until it is pinned.
    expect(screen.getByText('click to pin')).toBeInTheDocument();

    fireEvent.pointerLeave(plot);
    expect(figure.getByTestId('reading')).toHaveTextContent(/^Latest #140/);
    expect(screen.queryByText('click to pin')).not.toBeInTheDocument();
  });

  it('pins the request clicked, its card holding as the pointer moves on, until released', () => {
    render(<SessionChart requests={requests} label="Context" />);
    const plot = screen.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1400, 200));

    fireEvent.click(plot, { clientX: 1205 });
    fireEvent.pointerMove(plot, { clientX: 100 });
    fireEvent.pointerLeave(plot);
    const card = within(screen.getByRole('region', { name: /^Pinned at request #121 · / }));
    expect(card.getByText('API value')).toBeInTheDocument();
    expect(screen.getByTestId('highlight')).toHaveClass('stroke-accent');

    fireEvent.click(card.getByRole('button', { name: 'Release' }));
    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();
    fireEvent.click(plot, { clientX: 1205 });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();
  });

  it('draws the cost of each request, or the cost so far', () => {
    const { rerender } = render(<SessionChart requests={requests} metric="cost" label="Cost" />);
    expect(document.querySelectorAll('[data-request]')).toHaveLength(140);
    expect(screen.getByText('This request')).toBeInTheDocument();

    rerender(<SessionChart requests={requests} metric="spent" label="Spent" />);
    // A line, with a dot at each miss.
    expect(document.querySelectorAll('[data-request]')).toHaveLength(3);
    expect(screen.getByText('So far')).toBeInTheDocument();
  });

  it('says when there is nothing to draw', () => {
    render(<SessionChart requests={[]} label="Context" />);

    expect(screen.getByText('No request of this session is stored.')).toBeInTheDocument();
  });
});
