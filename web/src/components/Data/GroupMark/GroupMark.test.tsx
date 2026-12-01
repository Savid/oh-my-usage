import { describe, expect, it } from 'vitest';
import { render } from '@/test-utils';
import { chartGroup } from '@/lib/breakdown';
import { GroupMark } from './GroupMark';

describe('GroupMark', () => {
  it('draws a session or client as a dot in its colour, and the rest hollow', () => {
    const { container, rerender } = render(
      <GroupMark group={chartGroup({ source: 'amp', sessionId: 'T-1' }, 'session', 1)} />
    );
    expect(container.querySelector('svg')).toHaveClass('text-series-2');
    expect(container.querySelector('circle')).toHaveAttribute('fill', 'currentColor');

    rerender(<GroupMark group={chartGroup({}, 'session', 4, true)} />);
    expect(container.querySelector('circle')).toHaveAttribute('fill', 'none');
  });

  it("draws a provider's group as its mark", () => {
    const { container } = render(
      <GroupMark
        group={{ key: 'anthropic', name: 'Anthropic', provider: 'anthropic', tone: chartGroup({}, 'session', 0).tone }}
      />
    );
    expect(container.querySelector('circle')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });
});
