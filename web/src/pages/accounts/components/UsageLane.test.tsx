import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import { keyFixture, seatFixture, strayFixture, trendsFixture } from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { UsageLane } from './UsageLane';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const span = { start: NOW_MS - 7 * DAY, end: NOW_MS + 7 * DAY };
const base = { trends: trendsFixture.trends, span, now: NOW_MS, paused: false };

describe('UsageLane', () => {
  it('reads the record under the pointer, and the forecast beyond now', () => {
    const { rerender } = render(<UsageLane {...base} account={seatFixture} cursor={NOW_MS - 6 * HOUR} />);

    // Six hours ago the seat's week stood at 74%.
    // One readout: the main window first, then the other windows.
    expect(screen.getByTestId('readout')).toHaveTextContent(/^74% · Fable \d+%$/);

    rerender(<UsageLane {...base} account={seatFixture} cursor={NOW_MS + 2 * DAY} />);
    // Past its reset in 21 hours, a new window: nothing used.
    expect(screen.getByTestId('cursor')).toHaveTextContent('0% forecast');

    rerender(<UsageLane {...base} account={seatFixture} cursor={span.end + HOUR} />);
    expect(screen.queryByTestId('cursor')).not.toBeInTheDocument();
  });

  it('says where the window is heading to a screen reader', () => {
    render(<UsageLane {...base} account={seatFixture} />);

    // The seat's week fills about half a point an hour, short of its limit by the reset.
    expect(
      screen.getByText(/^7 Day: at this pace it reaches \d+% by its reset in 21h\.$/).closest('.sr-only')
    ).not.toBeNull();
  });

  it('holds a paused window level until its reset', () => {
    const climbing = {
      accountId: strayFixture.id,
      limitId: 'codex:7d',
      points: [
        { at: at(-10 * HOUR), usedFraction: 0.3 },
        { at: at(-HOUR), usedFraction: 0.48 },
      ],
    };
    const week = {
      id: 'codex:7d',
      label: '7 days',
      usedFraction: 0.5,
      resetsAt: at(50 * HOUR),
      windowSeconds: 604_800,
    };
    render(<UsageLane {...base} account={{ ...strayFixture, limits: [week] }} trends={[climbing]} paused />);

    expect(screen.queryByTestId('runout')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('held')).getByText('paused · holds')).toBeInTheDocument();
    expect(screen.getByText('7 days: paused, so it holds at 50%.')).toBeInTheDocument();
  });

  it('hatches a spent window until it resets', () => {
    const spent = { id: 'codex:7d', label: '7 days', usedFraction: 1, resetsAt: at(30 * HOUR) };
    render(<UsageLane {...base} account={{ ...strayFixture, limits: [spent] }} />);

    expect(screen.getByTestId('dead')).toBeInTheDocument();
    expect(screen.getByText('7 days is spent until it resets.')).toBeInTheDocument();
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
});
