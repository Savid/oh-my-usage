import { describe, expect, it } from 'vitest';
import type { AccountPriority } from '@/api';
import { render, screen } from '@/test-utils';
import { at, NOW_MS } from '@/test-utils/time';
import { PriorityPill } from './PriorityPill';

const ranked: AccountPriority = {
  position: 1,
  rank: 2,
  standing: 'ranked',
  reason: 'headroom',
  behindBecause: 'secondary-drain',
  usageRanked: true,
  blocked: false,
  inReserve: false,
  hot: false,
  accountPriority: 0,
  weekUsed: 0.4,
};

describe('PriorityPill', () => {
  it("says the gateway's place and why, in blue when it picks it, and what put it behind the one before", () => {
    render(<PriorityPill priority={ranked} now={NOW_MS} />);

    const pill = screen.getByTestId('priority');
    expect(pill).toHaveTextContent('Gateway pick: 2nd · 60% left');
    expect(pill).toHaveClass('text-info');
    expect(pill).toHaveAttribute('title', 'Behind the account before it because of less of its week to use per hour');
  });

  it('counts down to a saved reset that makes its week due', () => {
    render(<PriorityPill priority={{ ...ranked, reason: 'lapsing', lapsingAt: at(26 * 3_600_000) }} now={NOW_MS} />);

    expect(screen.getByTestId('priority')).toHaveTextContent('2nd · reset lapses in 1d 2h');
  });

  it('is grey for one held back, and can leave the reason to a badge', () => {
    render(
      <PriorityPill
        priority={{ ...ranked, rank: undefined, standing: 'last', reason: 'paused', blocked: true }}
        now={NOW_MS}
        reason="never"
      />
    );

    const pill = screen.getByTestId('priority');
    expect(pill).toHaveClass('text-muted');
    expect(pill).toHaveTextContent(/^Gateway pick: last$/);
  });

  it('keeps the reason for a wide screen and a screen reader', () => {
    render(
      <PriorityPill
        priority={{ ...ranked, rank: undefined, standing: 'later', reason: 'reserve', inReserve: true, reservePct: 10 }}
        now={NOW_MS}
        reason="wide"
      />
    );

    expect(screen.getByText('· under 10%', { exact: false })).toHaveClass('sr-only', 'lg:not-sr-only');
  });
});
