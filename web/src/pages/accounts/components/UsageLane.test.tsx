import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import {
  buildForecast,
  forecastsFixture,
  keyFixture,
  resetPlanSeats,
  seatFixture,
  strayFixture,
  trendsFixture,
} from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { UsageLane } from './UsageLane';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const span = { start: NOW_MS - 7 * DAY, end: NOW_MS + 7 * DAY };
const base = { trends: trendsFixture.trends, span, now: NOW_MS, paused: false };
const seatForecast = forecastsFixture.forecasts[0];

/** A Codex week, half used, resetting in fifty hours. */
const week = { id: 'codex:7d', label: '7 days', usedFraction: 0.5, resetsAt: at(50 * HOUR), windowSeconds: 604_800 };
const codex = { ...strayFixture, limits: [week] };
const codexForecast = (perHour: number): ReturnType<typeof buildForecast> =>
  buildForecast({ accountId: strayFixture.id, limitId: 'codex:7d', used: 0.5, perHour, resetsIn: 50 * HOUR });

/** A pinned card as it reads: its header, then each window's row. */
function readoutLines(): string[] {
  const readout = screen.getByTestId('readout');
  const words = (element: Element): string =>
    [...element.querySelectorAll('text')]
      .map(text => text.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  return [
    readout.querySelector('text')?.textContent ?? '',
    ...[...readout.querySelectorAll('[data-testid="readout-row"]')].map(words),
  ];
}

describe('UsageLane', () => {
  it('reads the record under the pointer, and the forecast beyond now with its band and basis once pinned', () => {
    const { rerender } = render(<UsageLane {...base} account={seatFixture} cursor={NOW_MS - 6 * HOUR} />);

    // Six hours ago the seat's week stood at 74%: pointing, the figure alone.
    expect(screen.getByTestId('readout')).toHaveTextContent(/^74%$/);
    // Pinned, a card: the main window, then the others side by side, one not recorded then said so.
    rerender(<UsageLane {...base} account={seatFixture} cursor={NOW_MS - 6 * HOUR} pinned />);
    expect(readoutLines()).toEqual(['RECORDED', '7d 74%', '5h —', expect.stringMatching(/^Fable \d+%$/)]);

    rerender(<UsageLane {...base} account={seatFixture} forecast={seatForecast} cursor={NOW_MS + 10 * HOUR} />);
    expect(screen.getByTestId('readout')).toHaveTextContent(/^80% forecast$/);
    rerender(<UsageLane {...base} account={seatFixture} forecast={seatForecast} cursor={NOW_MS + 10 * HOUR} pinned />);
    expect(readoutLines()).toEqual([
      // Each window with how long from the moment until it resets.
      'FORECAST · based on 4 wk',
      '7d 80% 11h',
      '5h —',
      'Fable 92% 11h',
    ]);

    rerender(<UsageLane {...base} account={seatFixture} forecast={seatForecast} cursor={span.end + HOUR} />);
    expect(screen.queryByTestId('cursor')).not.toBeInTheDocument();
  });

  it('reads a window forecast to run out as all of it, out, until it resets', () => {
    // Half used, two points an hour: out in 25h, 25h before it resets.
    render(<UsageLane {...base} account={codex} forecast={codexForecast(0.02)} cursor={NOW_MS + 30 * HOUR} />);

    expect(screen.getByTestId('readout')).toHaveTextContent(/^100% out$/);
  });

  it('knows nothing of another window past its reset, and does not call it empty', () => {
    const fiveHour = { id: 'codex:5h', label: '5 hours', usedFraction: 0.4, resetsAt: at(2 * HOUR) };
    const account = { ...codex, limits: [week, fiveHour] };
    const { rerender } = render(<UsageLane {...base} account={account} cursor={NOW_MS + HOUR} pinned />);
    expect(readoutLines()).toContain('5h 40% 60m');

    // With a figure beside it, it is said unknown; with nothing known at all, there is no card.
    rerender(
      <UsageLane {...base} account={account} forecast={codexForecast(0.001)} cursor={NOW_MS + 3 * HOUR} pinned />
    );
    expect(readoutLines()).toContain('5h —');
    rerender(<UsageLane {...base} account={account} cursor={NOW_MS + 3 * HOUR} pinned />);
    expect(screen.queryByTestId('readout')).not.toBeInTheDocument();
  });

  it('says where the window is heading to a screen reader', () => {
    render(<UsageLane {...base} account={seatFixture} forecast={seatForecast} />);

    expect(
      screen.getByText('7 Day: at this pace it reaches 84% by its reset in 21h; based on 4 wk.').closest('.sr-only')
    ).not.toBeNull();
  });

  it('flags a run-out in red and the dead time after it, and a possible one in amber', () => {
    const { rerender } = render(<UsageLane {...base} account={codex} forecast={codexForecast(0.02)} />);

    expect(screen.getByTestId('runout')).toHaveTextContent('■ out 1d 1h');
    expect(screen.getByTestId('runout').querySelector('line')).toHaveClass('stroke-danger');
    expect(screen.getByTestId('dead')).toBeInTheDocument();

    rerender(
      <UsageLane {...base} account={codex} forecast={{ ...codexForecast(0.008), mayRunOutAt: at(40 * HOUR) }} />
    );
    expect(screen.getByTestId('runout')).toHaveTextContent('▲ may run out 1d 16h');
    expect(screen.getByTestId('runout').querySelector('line')).toHaveClass('stroke-warn');
    expect(screen.queryByTestId('dead')).not.toBeInTheDocument();
  });

  it('points past the edge at what falls beyond it, and stops its drawings there', () => {
    // A day ahead on the lane; the run-out is a day and an hour out, the reset two days.
    const short = { start: NOW_MS - 2 * DAY, end: NOW_MS + DAY };
    render(<UsageLane {...base} span={short} account={codex} forecast={codexForecast(0.02)} />);

    const runOut = screen.getByTestId('runout');
    expect(runOut).toHaveTextContent('■ out 1d 1h →');
    expect(runOut.querySelector('line')).toBeNull();
    expect(screen.getByTestId('reset')).toHaveTextContent('7d in 2d 2h →');
    // The forecast ends on the edge, not stacked against it.
    const d = screen.getByTestId('forecast').getAttribute('d')!;
    expect(d.trim().split(' L').at(-1)).toMatch(/^960\.0 /);
    expect(d.match(/L960\.0 /g)).toHaveLength(1);
    // And the run-out's words do not sit on the reset's.
    const reset = screen.getByTestId('reset').querySelector('text')!;
    expect(reset.getAttribute('y')).not.toBe(runOut.querySelector('text')!.getAttribute('y'));
  });

  it('never draws a climb or a run-out while held, whatever an older forecast says', () => {
    // A forecast from before the pause, running out in a day.
    render(<UsageLane {...base} account={codex} forecast={codexForecast(0.02)} paused />);

    expect(screen.queryByTestId('runout')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dead')).not.toBeInTheDocument();
    // Level from now to the reset.
    const d = screen.getByTestId('forecast').getAttribute('d')!;
    const ys = [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map(match => match[1]);
    expect(new Set(ys).size).toBe(1);
  });

  it('makes nothing of a run-out already past', () => {
    render(<UsageLane {...base} account={codex} forecast={{ ...codexForecast(0.008), mayRunOutAt: at(-HOUR) }} />);

    expect(screen.queryByTestId('runout')).not.toBeInTheDocument();
  });

  it('hatches a paused account, and says it holds', () => {
    render(<UsageLane {...base} account={codex} forecast={codexForecast(0)} paused />);

    expect(screen.queryByTestId('runout')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('held')).getByText('paused · holds')).toBeInTheDocument();
    expect(screen.getByText('7 days: paused, so it holds at 50%.')).toBeInTheDocument();
  });

  it('hatches a spent window until it resets', () => {
    const spent = { id: 'codex:7d', label: '7 days', usedFraction: 1, resetsAt: at(30 * HOUR) };
    render(<UsageLane {...base} account={{ ...strayFixture, limits: [spent] }} />);

    expect(screen.getByTestId('dead')).toBeInTheDocument();
  });

  it('says the moment under the pointer, and when it leaves', () => {
    const onCursor = vi.fn();
    render(<UsageLane {...base} account={keyFixture} onCursor={onCursor} />);

    const target = screen.getByTestId('lane').querySelector('rect[pointer-events="all"]')!;
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 96));
    fireEvent.pointerMove(target, { clientX: 720 });
    // Three quarters across a fortnight that is half past, half to come: three and a half days ahead.
    expect(onCursor).toHaveBeenLastCalledWith(NOW_MS + 3.5 * DAY);

    fireEvent.pointerLeave(target);
    expect(onCursor).toHaveBeenLastCalledWith(undefined);
  });

  it('pins the moment clicked, and draws a pinned moment in the accent', () => {
    const onPin = vi.fn();
    const { rerender } = render(<UsageLane {...base} account={keyFixture} onPin={onPin} />);

    const target = screen.getByTestId('lane').querySelector('rect[pointer-events="all"]')!;
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 96));
    fireEvent.click(target, { clientX: 720 });
    expect(onPin).toHaveBeenLastCalledWith(NOW_MS + 3.5 * DAY);

    rerender(<UsageLane {...base} account={keyFixture} onPin={onPin} cursor={NOW_MS + DAY} pinned />);
    expect(screen.getByTestId('cursor')).toHaveAttribute('data-pinned', 'true');
    expect(screen.getByTestId('cursor').querySelector('line')).toHaveClass('stroke-accent');
  });

  it('marks the latest a planned reset is spent, inside the lane only', () => {
    const { rerender } = render(<UsageLane {...base} account={resetPlanSeats.fillingFirst} />);
    expect(screen.getByTestId('planned-reset')).toBeInTheDocument();

    // Its latest moment is past the lane's end: the row's own line says it.
    rerender(<UsageLane {...base} span={{ ...span, end: NOW_MS + DAY }} account={resetPlanSeats.fillingFirst} />);
    expect(screen.queryByTestId('planned-reset')).not.toBeInTheDocument();
  });
});
