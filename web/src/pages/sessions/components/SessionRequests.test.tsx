import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import { longSessionFixture, sessionFixture } from '@/test-utils/handlers';
import { SessionRequests } from './SessionRequests';

describe('SessionRequests', () => {
  it('lists the requests in the order given, marking those that started over', () => {
    render(<SessionRequests requests={sessionFixture.requests} />);

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(6);
    expect(
      within(rows[0]!)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Started', 'Model', 'Went on', 'Context', 'Cache read', 'Cache write', 'Output', 'API value']);

    const went = rows.slice(1).map(row => within(row).getAllByRole('cell')[1]!.textContent);
    expect(went).toEqual(['▲ started over', '+2 messages', '+2 messages', '▲ started over', '+2 messages']);
    expect(
      within(rows[4]!)
        .getAllByRole('cell')
        .map(cell => cell.textContent)
    ).toEqual(['claude-opus-5', '▲ started over', '468K', '0', '468K', '480', '$8.80']);
    expect(rows[4]).toHaveAttribute('title', 'req-4');
  });

  it('sorts by the header picked, the most first, and the other way when picked again', () => {
    render(<SessionRequests requests={sessionFixture.requests} />);
    const ids = (): (string | null)[] =>
      within(screen.getByRole('table'))
        .getAllByRole('row')
        .slice(1)
        .map(row => row.getAttribute('title'));
    const given = ids();
    expect(screen.getByRole('columnheader', { name: 'Started' })).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: 'Cache write' }));
    expect(screen.getByRole('columnheader', { name: 'Cache write' })).toHaveAttribute('aria-sort', 'descending');
    const writes = (): number[] =>
      ids().map(id => sessionFixture.requests.find(request => request.requestId === id)!.usage.cacheWriteTokens);
    expect(writes()).toEqual([...writes()].sort((a, b) => b - a));

    fireEvent.click(screen.getByRole('button', { name: 'Cache write' }));
    expect(writes()).toEqual([...writes()].sort((a, b) => a - b));
    expect(ids()).not.toEqual(given);
  });

  it('marks a request that went on yet wrote much of its context again', () => {
    const missed = longSessionFixture.requests[95]!;
    render(<SessionRequests requests={[missed]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[1]).toHaveTextContent('▲ cache miss');
  });

  it('starts a model quietly: the gateway keeps its state per model', () => {
    const first = { ...sessionFixture.requests[0]!, model: 'claude-haiku-5-5', restart: false };
    render(<SessionRequests requests={[first]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[1]).toHaveTextContent(/^started$/);
  });

  it('names a model that stood in for another, and a turn that did not end well', () => {
    const request = { ...sessionFixture.requests[1]!, model: 'claude-haiku-5-5', stopReason: 'error' };
    render(<SessionRequests requests={[request]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[0]).toHaveTextContent(
      'claude-haiku-5-5 for claude-opus-5 · error'
    );
  });

  it('says when nothing is stored', () => {
    render(<SessionRequests requests={[]} />);

    expect(screen.getByText('No request of this session is stored.')).toBeInTheDocument();
  });
});
