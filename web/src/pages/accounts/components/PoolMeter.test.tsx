import { describe, expect, it } from 'vitest';
import type { PoolForecast } from '@/api';
import { render, screen } from '@/test-utils';
import type { Pool } from '@/lib/pools';
import { at, NOW_MS } from '@/test-utils/time';
import { PoolMeter } from './PoolMeter';

const HOUR = 3_600_000;

const pool: Pool = {
  provider: 'anthropic',
  limitId: 'anthropic:7d',
  label: '7 Day',
  seats: 8,
  used: 3.4,
  usedFraction: 0.425,
  severity: 'normal',
  nextReset: at(2 * HOUR),
  staggered: true,
};

function simulated(overrides: Partial<PoolForecast> = {}): PoolForecast {
  return {
    provider: 'anthropic',
    limitId: 'anthropic:7d',
    seats: 8,
    seatsLeftOut: 0,
    horizonSeconds: 7 * 24 * 3600,
    ahead: 0.6,
    wasted: { p10: 0.2, p50: 0.28, p90: 0.35 },
    ...overrides,
  };
}

function renderMeter(overrides: Partial<Pool> = {}, forecast?: PoolForecast): ReturnType<typeof render> {
  return render(
    <ul>
      <PoolMeter pool={{ ...pool, ...overrides }} now={NOW_MS} forecast={forecast} />
    </ul>
  );
}

describe('PoolMeter', () => {
  it('reads a provider as one line: who, how much is used, and nothing more without a forecast', () => {
    const { container } = renderMeter();

    // The window, the seats and the next reset are heard after the name, and on hover; not on the line.
    const line = screen.getByRole('listitem');
    expect(line).not.toHaveAttribute('aria-label');
    expect(line).toHaveAttribute('title', 'Anthropic 7 Day · 8 seats · next reset in 2h');
    expect(screen.getByText('7 Day · 8 seats · next reset in 2h')).toHaveClass('sr-only');
    expect(line).toHaveAttribute('data-severity', 'normal');
    expect(line).toHaveTextContent(/^Anthropic 7 Day · 8 seats · next reset in 2h43%used$/);
    // The meter fills to the share used, in the provider's colour.
    expect(container.querySelector('rect.fill-anthropic')).toHaveAttribute('width', '42.5');
    expect(screen.queryByTestId('pool-forecast')).not.toBeInTheDocument();
    expect(screen.queryByTestId('verdict')).not.toBeInTheDocument();
  });

  it('says how many of its seats a partial forecast is from', () => {
    renderMeter({ seats: 13 }, simulated({ seats: 12, seatsLeftOut: 1 }));

    expect(screen.getByRole('listitem').getAttribute('title')).toContain('Forecast from 12 of 13 seats');
  });

  it('says when the reset is, not the next one, when every account resets together', () => {
    renderMeter({ seats: 1, staggered: false, nextReset: at(45 * HOUR) });

    expect(screen.getByText('7 Day · resets in 1d 21h')).toHaveClass('sr-only');
  });

  it('marks a pool near its limit, and one that is spent, in words as well as colour', () => {
    const { unmount } = renderMeter({ usedFraction: 0.87, severity: 'warn' });
    expect(screen.getByRole('listitem')).toHaveTextContent('▲87%used, near limit');
    unmount();

    renderMeter({ usedFraction: 1.2, severity: 'danger' });
    expect(screen.getByRole('listitem')).toHaveTextContent('■120%used, spent');
    // The meter stops full.
    expect(document.querySelector('rect.fill-anthropic')).toHaveAttribute('width', '100');
  });

  it('runs the meter on to where the pool stands when capacity comes back, and says how much it wastes', () => {
    renderMeter({}, simulated());

    const ahead = screen.getByTestId('pool-forecast');
    expect(ahead).toHaveAttribute('x', '42.5');
    expect(Number(ahead.getAttribute('width'))).toBeCloseTo(17.5);
    expect(ahead).toHaveClass('fill-anthropic');
    expect(screen.getByTestId('verdict')).toHaveTextContent('~28% wasted');
    expect(screen.getByTestId('verdict')).toHaveClass('text-muted');
    // The range is heard and on hover.
    expect(screen.getByText('20%–35% likely to go unused before resets.')).toHaveClass('sr-only');
    expect(screen.getByRole('listitem').getAttribute('title')).toMatch(/20%–35% likely to go unused before resets\.$/);
  });

  it('is quietly on pace when next to nothing goes unused', () => {
    renderMeter({}, simulated({ wasted: { p10: 0, p50: 0.03, p90: 0.07 } }));

    expect(screen.getByTestId('verdict')).toHaveTextContent(/^on pace/);
  });

  it('flags a large waste in a word and a mark, not colour alone', () => {
    renderMeter({}, simulated({ wasted: { p10: 0.5, p50: 0.62, p90: 0.7 } }));

    expect(screen.getByTestId('verdict')).toHaveTextContent(/^▼ ~62% wasted/);
    expect(screen.getByTestId('verdict')).toHaveClass('text-warn');
  });

  it('warns when every seat runs dry before resets bring capacity back', () => {
    renderMeter({}, simulated({ runOutAt: at(56 * HOUR), wasted: { p10: 0, p50: 0, p90: 0 } }));

    const ahead = screen.getByTestId('pool-forecast');
    expect(Number(ahead.getAttribute('width'))).toBeCloseTo(57.5);
    expect(ahead).toHaveClass('fill-warn');
    expect(screen.getByTestId('verdict')).toHaveTextContent(/^▲ out in 2d 8h/);
    expect(
      screen.getByText('At this pace every seat is spent in 2d 8h, before resets bring capacity back.')
    ).toHaveClass('sr-only');
  });

  it('makes nothing of a run-out already past', () => {
    renderMeter({}, simulated({ runOutAt: at(-HOUR), wasted: { p10: 0, p50: 0.02, p90: 0.04 } }));

    expect(screen.getByTestId('verdict')).not.toHaveTextContent('out');
    expect(screen.getByTestId('pool-forecast')).not.toHaveClass('fill-warn');
  });

  it('says it may run out when only busy demand runs it dry', () => {
    renderMeter({}, simulated({ mayRunOutAt: at(80 * HOUR) }));

    expect(screen.getByTestId('verdict')).toHaveTextContent(/^▲ may run out/);
  });
});
