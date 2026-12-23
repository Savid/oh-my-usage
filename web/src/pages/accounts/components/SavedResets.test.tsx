import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test-utils';
import { lapsingSeatFixture, seatFixture, strayFixture } from '@/test-utils/handlers';
import { formatDateTime } from '@/lib/format';
import { at, NOW_MS } from '@/test-utils/time';
import { SavedResets } from './SavedResets';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const on = (ms: number): string => formatDateTime(NOW_MS + ms);

describe('SavedResets', () => {
  it('lists each reset with what it clears, whether it can be spent and when it expires', () => {
    render(<SavedResets resets={seatFixture.resets} limits={seatFixture.limits} now={NOW_MS} />);

    const panel = screen.getByRole('region', { name: 'Saved resets' });
    expect(panel).toHaveTextContent('Saved resets21 usable now');

    const resets = within(panel).getAllByRole('listitem');
    expect(resets).toHaveLength(2);
    // The limits are named as the page names them, not by their IDs.
    expect(resets[0]).toHaveTextContent(
      `full resetOne full limit reset (November 2026)usable nowClears 7 Day, 7 Day Fable · expires ${on(28 * DAY)}, in 28d`
    );
    expect(within(resets[0]!).getByText('usable now')).toHaveAttribute('data-tone', 'ok');
    expect(within(resets[0]!).getByTestId('reset-kind')).toHaveClass('text-info');
    expect(resets[1]).toHaveTextContent(
      `Fable weekNew model launch: one Fable reset at 6 monthsnot usable yetClears 7 Day Fable · expires ${on(117 * DAY)}, in 117d`
    );
    expect(within(resets[1]!).getByText('not usable yet')).toHaveAttribute('data-tone', 'neutral');
  });

  it('says when a reset on cooldown can be spent, and how many one holds', () => {
    render(
      <SavedResets
        resets={{
          available: 2,
          usable: 0,
          cooldownUntil: at(3 * HOUR),
          saved: [
            {
              state: 'cooldown',
              scope: 'full',
              remainingCount: 2,
              usable: true,
              clears: ['anthropic:7d'],
              expiresAt: at(2 * DAY),
            },
          ],
        }}
        limits={seatFixture.limits}
        now={NOW_MS}
      />
    );

    const reset = screen.getByRole('listitem');
    expect(within(reset).getByTestId('reset-kind')).toHaveTextContent('full reset ×2');
    expect(within(reset).getByText('usable in 3h')).toHaveAttribute('data-tone', 'warn');
  });

  it('marks a reset that lapses before its window resets', () => {
    render(<SavedResets resets={lapsingSeatFixture.resets} limits={lapsingSeatFixture.limits} now={NOW_MS} />);

    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent(
      `Clears 7 Day, 7 Day Fable · ▲ expires ${on(12 * HOUR)}, in 12h, before 7 Day resets: spend it or lose it`
    );
    expect(within(first!).getByText(/before 7 Day resets/)).toHaveClass('text-warn');
    // One that cannot be spent is not lapsing: there is nothing to do about it.
    expect(second).toHaveTextContent(`Clears 7 Day Fable · expires ${on(117 * DAY)}, in 117d`);
    expect(within(second!).queryByText('▲')).not.toBeInTheDocument();
  });

  it('shows a reset the provider says little about', () => {
    render(<SavedResets resets={strayFixture.resets} limits={strayFixture.limits} now={NOW_MS} />);

    expect(screen.getByRole('region', { name: 'Saved resets' })).toHaveTextContent(
      /^Saved resets1full resetA limit reset/
    );
    // Codex does not say whether it can be spent, so no word on that.
    expect(screen.getByRole('listitem')).toHaveTextContent(
      `full resetA limit resetWhat it clears is not said · expires ${on(30 * DAY)}, in 30d`
    );
    expect(screen.queryByText(/usable now/)).not.toBeInTheDocument();
  });

  it('counts the resets the provider did not describe, and names a limit it does not report by its ID', () => {
    render(
      <SavedResets
        resets={{
          available: 4,
          saved: [
            { state: 'unknown', scope: 'full', clears: ['anthropic:1h'] },
            { state: 'unknown', scope: 'full', clears: ['anthropic:1h'] },
          ],
        }}
        limits={seatFixture.limits}
        now={NOW_MS}
      />
    );

    const resets = screen.getAllByRole('listitem');
    expect(resets).toHaveLength(2);
    expect(resets[0]).toHaveTextContent('full resetA limit resetClears anthropic:1h · does not expire');
    expect(screen.getByText('And 2 more the provider did not describe.')).toBeInTheDocument();
  });

  it('says how many are held when none is described', () => {
    render(<SavedResets resets={{ available: 3, usable: 0, soonestExpiresAt: at(DAY) }} limits={[]} now={NOW_MS} />);

    expect(screen.getByRole('region', { name: 'Saved resets' })).toHaveTextContent('Saved resets30 usable now');
    expect(screen.getByText('3 the provider did not describe.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('says when the account holds none', () => {
    const { rerender } = render(<SavedResets resets={undefined} limits={[]} now={NOW_MS} />);

    expect(screen.getByText('This account holds no saved resets.')).toBeInTheDocument();

    rerender(<SavedResets resets={{ available: 0 }} limits={[]} now={NOW_MS} />);

    expect(screen.getByText('This account holds no saved resets.')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});
