import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test-utils';
import { longSessionFixture } from '@/test-utils/handlers';
import { SessionCache } from './SessionCache';

const { counts } = longSessionFixture.summary;

describe('SessionCache', () => {
  it('says how much the cache served, and what the writes cost at Anthropic rates', () => {
    render(<SessionCache counts={counts} anthropic />);

    expect(screen.getByText('97%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Context tokens: 97% read from the cache' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Input cost: 30% on cache writes' })).toBeInTheDocument();
    expect(screen.getByText(/^Cache writes are/)).toHaveTextContent(
      'Cache writes are 3% of the context and 30% of what it cost to send.'
    );
  });

  it('leaves the cost split out for another provider', () => {
    render(<SessionCache counts={counts} anthropic={false} />);

    expect(screen.queryByRole('img', { name: /^Input cost/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Cache writes are/)).not.toBeInTheDocument();
  });

  it('says when nothing was sent', () => {
    render(<SessionCache counts={{ ...counts, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }} anthropic />);

    expect(screen.getByText('The session sent no context.')).toBeInTheDocument();
  });
});
