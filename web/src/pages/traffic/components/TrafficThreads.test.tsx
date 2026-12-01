import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { staleThreadsFixture, threadsFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { TrafficThreads } from './TrafficThreads';

describe('TrafficThreads', () => {
  it('lists each conversation, the most recent first, leading to its requests', () => {
    render(<TrafficThreads list={threadsFixture} pending={false} failed={false} now={NOW_MS} />);

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0]!)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Thread', 'Last', 'Requests', 'Cache read', 'Cache write', 'Restarts', 'API value']);

    const amp = within(rows[1]!);
    expect(amp.getByRole('rowheader')).toHaveTextContent('T-01a22ffc-571c… Amp');
    expect(amp.getByRole('link', { name: 'T-01a22ffc-571c…' })).toHaveAttribute(
      'href',
      '/threads/amp/T-01a22ffc-571c-7628-8229-fd8109e1a25f'
    );
    expect(amp.getAllByRole('cell').map(cell => cell.textContent)).toEqual([
      '40 s ago',
      '412',
      '152M',
      '1.91M',
      '▲ 2',
      '$96.40',
    ]);

    // A conversation that never started over says so quietly.
    expect(within(rows[2]!).getByRole('rowheader')).toHaveTextContent('8f4c2a7e-1b3… Claude Code');
    expect(within(rows[2]!).getAllByRole('cell')[4]).toHaveTextContent(/^0$/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows an id it cannot address without a link', () => {
    const odd = { ...threadsFixture.threads[0]!, threadId: 'a/b' };
    render(<TrafficThreads list={{ ...threadsFixture, threads: [odd] }} pending={false} failed={false} now={NOW_MS} />);

    expect(screen.getByRole('rowheader')).toHaveTextContent('a/b Amp');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says how old the list is when the gateway stopped answering, and what it dropped', () => {
    render(<TrafficThreads list={staleThreadsFixture} pending={false} failed={false} now={NOW_MS} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '▲ Read 12 min ago: GET /v1/usage/requests: connection refused'
    );
    expect(screen.getByText(/^37 requests left the gateway's log before they were read/)).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('says when the gateway keeps no request log', () => {
    render(
      <TrafficThreads
        list={{ available: false, missedRequests: 0, threads: [] }}
        pending={false}
        failed={false}
        now={NOW_MS}
      />
    );

    expect(screen.getByText(/this gateway keeps none/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says when no client named a thread', () => {
    render(<TrafficThreads list={{ ...threadsFixture, threads: [] }} pending={false} failed={false} now={NOW_MS} />);

    expect(screen.getByText('No client named a thread in the last 7 days.')).toBeInTheDocument();
  });

  it('says it is loading, and when it could not load', () => {
    const { rerender } = render(<TrafficThreads list={undefined} pending failed={false} now={NOW_MS} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the threads…');

    rerender(<TrafficThreads list={undefined} pending={false} failed now={NOW_MS} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the threads.');
  });
});
