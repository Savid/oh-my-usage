import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { longThreadFixture, threadFixture } from '@/test-utils/handlers';
import { ThreadRequests } from './ThreadRequests';

describe('ThreadRequests', () => {
  it('lists the requests in the order given, marking those that started over', () => {
    render(<ThreadRequests requests={threadFixture.requests} />);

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

  it('marks a request that went on yet wrote much of its context again', () => {
    const missed = longThreadFixture.requests[95]!;
    render(<ThreadRequests requests={[missed]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[1]).toHaveTextContent('▲ cache miss');
  });

  it('starts a model quietly: the gateway keeps its state per model', () => {
    const first = { ...threadFixture.requests[0]!, model: 'claude-haiku-5-5', restart: false };
    render(<ThreadRequests requests={[first]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[1]).toHaveTextContent(/^started$/);
  });

  it('names a model that stood in for another, and a turn that did not end well', () => {
    const request = { ...threadFixture.requests[1]!, model: 'claude-haiku-5-5', stopReason: 'error' };
    render(<ThreadRequests requests={[request]} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[0]).toHaveTextContent(
      'claude-haiku-5-5 for claude-opus-5 · error'
    );
  });

  it('says when nothing is stored', () => {
    render(<ThreadRequests requests={[]} />);

    expect(screen.getByText('No request of this thread is stored.')).toBeInTheDocument();
  });
});
