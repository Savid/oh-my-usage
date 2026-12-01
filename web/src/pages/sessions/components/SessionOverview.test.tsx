import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { longSessionFixture, sessionsFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { SessionOverview } from './SessionOverview';

const { summary } = longSessionFixture;

describe('SessionOverview', () => {
  it('says which session, where to open it, what it cost and what it came to', () => {
    render(<SessionOverview summary={summary} now={NOW_MS} />);

    expect(screen.getByRole('heading', { name: summary.sessionId })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in Amp/ })).toHaveAttribute(
      'href',
      `https://ampcode.com/threads/${summary.sessionId}`
    );
    expect(screen.getByText('$30.36')).toBeInTheDocument();

    // When it ran and on what, each named.
    const facts = within(screen.getByTestId('facts'));
    expect(facts.getAllByRole('term').map(term => term.textContent)).toEqual(['Started', 'Last', 'Models']);
    expect(facts.getAllByRole('definition').length).toBeGreaterThan(3);

    const tiles = Object.fromEntries(
      screen
        .getAllByRole('term')
        .filter(term => !term.closest('[data-testid="facts"]'))
        .map(term => [term.textContent, term.nextElementSibling?.textContent])
    );
    expect(tiles).toEqual({
      Requests: '140',
      'Peak context': '518K',
      'Cache hit': '97%',
      'Cache write': '1.31M',
      Output: '142K',
      Restarts: '▲ 2',
    });
    expect(screen.getByText(/^Started over 2 times\./)).toBeInTheDocument();
  });

  it('marks a session the cache serves poorly, and links only a client that has a page', () => {
    const code = sessionsFixture.sessions[1]!;
    const poor = { ...code, counts: { ...code.counts, cacheReadTokens: 100, cacheWriteTokens: 900, inputTokens: 0 } };
    render(<SessionOverview summary={poor} now={NOW_MS} />);

    expect(screen.getByText('Cache hit').nextElementSibling).toHaveTextContent('▲ 10%');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Started over/)).not.toBeInTheDocument();
  });
});
