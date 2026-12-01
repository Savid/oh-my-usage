import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { longThreadFixture } from '@/test-utils/handlers';
import { ThreadMisses } from './ThreadMisses';

describe('ThreadMisses', () => {
  it('lists the misses, the largest write first, each saying how it missed', () => {
    render(<ThreadMisses requests={longThreadFixture.requests} />);

    const items = screen.getAllByRole('listitem');
    expect(items.map(item => item.getAttribute('title'))).toEqual(['req-121', 'req-048', 'req-096']);
    expect(within(items[0]!).getByText(/started over/)).toBeInTheDocument();
    expect(within(items[2]!).getByText(/cache miss/)).toBeInTheDocument();
    expect(items[0]).toHaveTextContent(/^#121/);
  });

  it('says how many more there are than it lists', () => {
    render(<ThreadMisses requests={longThreadFixture.requests} limit={2} />);

    expect(screen.getByText('1 more miss in the requests below.')).toBeInTheDocument();
  });

  it('says when nothing missed', () => {
    render(<ThreadMisses requests={longThreadFixture.requests.slice(1, 40)} />);

    expect(screen.getByText(/^No request missed the cache/)).toBeInTheDocument();
  });
});
