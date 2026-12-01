import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { threadFixture } from '@/test-utils/handlers';
import { ThreadRequests } from './ThreadRequests';

describe('ThreadRequests', () => {
  it('lists the requests oldest first, marking the one that started over', () => {
    render(<ThreadRequests requests={threadFixture.requests} fromStart />);

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(6);
    expect(
      within(rows[0]!)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual(['Started', 'Model', 'Went on', 'Input', 'Output', 'Cache read', 'Cache write', 'API value']);

    const went = rows.slice(1).map(row => within(row).getAllByRole('cell')[1]!.textContent);
    expect(went).toEqual(['started', '+2 messages', '+2 messages', '▲ started over', '+2 messages']);
    expect(
      within(rows[4]!)
        .getAllByRole('cell')
        .map(cell => cell.textContent)
    ).toEqual(['claude-opus-5', '▲ started over', '10', '480', '0', '468K', '$8.80']);
    expect(rows[4]).toHaveAttribute('title', 'req-4');
  });

  it('marks the first request too when older ones were left out', () => {
    render(<ThreadRequests requests={threadFixture.requests} fromStart={false} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[1]).toHaveTextContent('▲ started over');
  });

  it('names a model that stood in for another, and a turn that did not end well', () => {
    const request = { ...threadFixture.requests[1]!, model: 'claude-haiku-5-5', stopReason: 'error' };
    render(<ThreadRequests requests={[request]} fromStart={false} />);

    expect(within(screen.getAllByRole('row')[1]!).getAllByRole('cell')[0]).toHaveTextContent(
      'claude-haiku-5-5 for claude-opus-5 · error'
    );
  });

  it('says when nothing is stored', () => {
    render(<ThreadRequests requests={[]} fromStart />);

    expect(screen.getByText('No request of this thread is stored.')).toBeInTheDocument();
  });
});
