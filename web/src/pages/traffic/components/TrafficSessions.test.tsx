import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import { staleSessionsFixture, sessionsFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { TrafficSessions } from './TrafficSessions';

describe('TrafficSessions', () => {
  it('lists each conversation, the most recent first, leading to its requests', () => {
    render(<TrafficSessions list={sessionsFixture} pending={false} failed={false} now={NOW_MS} />);

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0]!)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Session', 'Last', 'Requests', 'Peak context', 'Cache hit', 'Cache write', 'Restarts', 'API value']);

    const amp = within(rows[1]!);
    // Shortened, and whole for a wide screen: the stylesheet shows one, a test without it reads both.
    const id = amp.getByRole('rowheader');
    expect(id.querySelector('.xl\\:hidden')).toHaveTextContent(/^T-01a22ffc-571c…$/);
    expect(id.querySelector('.xl\\:inline')).toHaveTextContent(/^T-01a22ffc-571c-7628-8229-fd8109e1a25f$/);
    expect(id).toHaveTextContent(/ Amp$/);
    expect(amp.getByRole('link', { name: /^T-01a22ffc-571c…/ })).toHaveAttribute(
      'href',
      '/sessions/amp/T-01a22ffc-571c-7628-8229-fd8109e1a25f'
    );
    expect(amp.getAllByRole('cell').map(cell => cell.textContent)).toEqual([
      '40 s ago',
      '412',
      '471K',
      '99%',
      '1.91M',
      '▲ 2',
      '$96.40',
    ]);

    // A conversation that never started over says so quietly.
    expect(within(rows[2]!).getByRole('rowheader')).toHaveTextContent(/^8f4c2a7e-1b3….* Claude Code$/);
    expect(within(rows[2]!).getAllByRole('cell')[5]).toHaveTextContent(/^0$/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('sorts by the header picked, the latest first until one is, to find the costly, the large and the poorly cached', () => {
    const big = { ...sessionsFixture.sessions[1]!, sessionId: 'big', peakContextTokens: 900_000 };
    const list = { ...sessionsFixture, sessions: [...sessionsFixture.sessions, big] };
    render(<TrafficSessions list={list} pending={false} failed={false} now={NOW_MS} />);

    const order = (): string[] =>
      within(screen.getByRole('table'))
        .getAllByRole('rowheader')
        .map(cell => cell.textContent ?? '');
    const header = (name: string): HTMLElement => screen.getByRole('columnheader', { name });
    // The latest first, until a header is picked.
    expect(header('Last')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Peak context')).toHaveAttribute('aria-sort', 'none');
    expect(order()[2]).toMatch(/^big/);

    // Picked, a figure sorts the most first; picked again, the least.
    fireEvent.click(screen.getByRole('button', { name: 'Peak context' }));
    expect(header('Peak context')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Last')).toHaveAttribute('aria-sort', 'none');
    expect(order()[0]).toMatch(/^big/);
    fireEvent.click(screen.getByRole('button', { name: 'Peak context' }));
    expect(header('Peak context')).toHaveAttribute('aria-sort', 'ascending');
    expect(order().at(-1)).toMatch(/^big/);

    fireEvent.click(screen.getByRole('button', { name: 'Restarts' }));
    expect(order()[0]).toMatch(/^T-01a22ffc/);
  });

  it('marks a session the cache serves poorly', () => {
    const poor = {
      ...sessionsFixture.sessions[0]!,
      counts: { ...sessionsFixture.sessions[0]!.counts, cacheReadTokens: 600, cacheWriteTokens: 400, inputTokens: 0 },
    };
    render(
      <TrafficSessions list={{ ...sessionsFixture, sessions: [poor] }} pending={false} failed={false} now={NOW_MS} />
    );

    expect(screen.getAllByRole('cell')[3]).toHaveTextContent('▲ 60%');
  });

  it('shows an id it cannot address without a link', () => {
    const odd = { ...sessionsFixture.sessions[0]!, sessionId: 'a/b' };
    render(
      <TrafficSessions list={{ ...sessionsFixture, sessions: [odd] }} pending={false} failed={false} now={NOW_MS} />
    );

    expect(screen.getByRole('rowheader')).toHaveTextContent('a/b Amp');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says how old the list is when the gateway stopped answering, and what it dropped', () => {
    render(<TrafficSessions list={staleSessionsFixture} pending={false} failed={false} now={NOW_MS} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '▲ Read 12 min ago: GET /v1/usage/requests: connection refused'
    );
    expect(screen.getByText(/^37 requests left the gateway's log before they were read/)).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('says when the gateway keeps no request log', () => {
    render(
      <TrafficSessions
        list={{ available: false, missedRequests: 0, sessions: [] }}
        pending={false}
        failed={false}
        now={NOW_MS}
      />
    );

    expect(screen.getByText(/this gateway keeps none/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says when no client named a session', () => {
    render(<TrafficSessions list={{ ...sessionsFixture, sessions: [] }} pending={false} failed={false} now={NOW_MS} />);

    expect(screen.getByText('No client named a session in the last 7 days.')).toBeInTheDocument();
  });

  it('says it is loading, and when it could not load', () => {
    const { rerender } = render(<TrafficSessions list={undefined} pending failed={false} now={NOW_MS} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the sessions…');

    rerender(<TrafficSessions list={undefined} pending={false} failed now={NOW_MS} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the sessions.');
  });
});
