import { describe, expect, it } from 'vitest';
import { formatClock, formatDateTime } from '@/lib/format';
import { render, screen } from '@/test-utils';
import { NOW_MS } from '@/test-utils/time';
import { TimelineAxis } from './TimelineAxis';

const DAY = 24 * 3_600_000;
const span = { start: NOW_MS - 7 * DAY, end: NOW_MS + 7 * DAY };

describe('TimelineAxis', () => {
  it('marks now between what is recorded and what is forecast', () => {
    render(<TimelineAxis span={span} now={NOW_MS} />);

    const axis = screen.getByRole('img', {
      name: `From ${formatDateTime(span.start)}, recorded, to now, then forecast to ${formatDateTime(span.end)}`,
    });
    expect(axis).toHaveTextContent(`NOW ${formatClock(NOW_MS)}`);
    expect(axis).toHaveTextContent('◂ RECORDED');
    expect(axis).toHaveTextContent('FORECAST ▸');
    expect(screen.queryByTestId('axis-cursor')).not.toBeInTheDocument();
  });

  it('names the moment the pointer reads', () => {
    render(<TimelineAxis span={span} now={NOW_MS} cursor={NOW_MS + DAY} />);

    expect(screen.getByTestId('axis-cursor')).toHaveTextContent(formatDateTime(NOW_MS + DAY));
  });

  it('names a pinned moment as pinned', () => {
    render(<TimelineAxis span={span} now={NOW_MS} cursor={NOW_MS + DAY} pinned />);

    expect(screen.getByTestId('axis-cursor')).toHaveTextContent(`PINNED ${formatDateTime(NOW_MS + DAY)}`);
  });
});
