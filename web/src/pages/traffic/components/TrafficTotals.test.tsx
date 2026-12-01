import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test-utils';
import { trafficFixture } from '@/test-utils/handlers';
import { TrafficTotals } from './TrafficTotals';

describe('TrafficTotals', () => {
  it('puts the hour, day and week side by side: the cost, then requests, tokens and the share cached', () => {
    render(<TrafficTotals windows={trafficFixture.windows} />);

    expect(screen.getAllByRole('term').map(term => term.textContent)).toEqual(['Last hour', '24 hours', '7 days']);
    expect(screen.getByText('$249')).toBeInTheDocument();
    expect(screen.getByText('$1,068')).toBeInTheDocument();
    expect(screen.getAllByText(/cached$/)).toHaveLength(3);
  });

  it('leaves the cache out when nothing was sent', () => {
    const quiet = trafficFixture.windows.map(window => ({
      ...window,
      total: { ...window.total, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    }));
    render(<TrafficTotals windows={quiet} />);

    expect(screen.queryByText(/cached$/)).not.toBeInTheDocument();
  });
});
