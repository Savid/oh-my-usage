import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test-utils';
import { chartGroup } from '@/lib/breakdown';
import { formatCount, formatPercent } from '@/lib/format';
import { MomentList } from './MomentList';
import type { MomentListProps } from './MomentList.types';

const base: MomentListProps = {
  title: '14:02:31 · 3m before',
  noun: ['session', 'sessions'],
  format: value => formatCount(Math.round(value)),
  suffix: '/s',
  adds: true,
  onRelease: () => undefined,
};

const entries = [
  { group: chartGroup({ source: 'amp', sessionId: 'T-small' }, 'session', 1), drawn: true, value: 5 },
  { group: chartGroup({}, 'session', 0), drawn: false, value: 2 },
  { group: chartGroup({ source: 'amp', sessionId: 'T-big' }, 'session', 0), drawn: false, value: 90 },
];

describe('MomentList', () => {
  it('lists every group highest first, adds them up, and leads a session to its page', () => {
    render(<MomentList {...base} entries={entries} />);

    const list = screen.getByRole('region', { name: 'Pinned at 14:02:31 · 3m before' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      expect.stringMatching(/^Open session T-big Amp90\/s→$/),
      expect.stringMatching(/^Open session T-small Amp5\/s→$/),
      'No session2/s',
    ]);
    expect(within(rows[0]!).getByRole('link')).toHaveAttribute('href', '/sessions/amp/T-big');
    expect(within(list).getByText(/^3 sessions/)).toHaveTextContent('3 sessions · 97/s');
  });

  it('lists a share without adding it up, a share of nothing last', () => {
    render(
      <MomentList
        {...base}
        format={formatPercent}
        suffix=""
        adds={false}
        entries={[{ ...entries[0]!, value: undefined }, entries[2]!].map((entry, index) => ({
          ...entry,
          value: index === 0 ? undefined : 0.9,
        }))}
      />
    );

    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/T-big.*90%/);
    expect(rows[1]).toHaveTextContent(/T-small.*—/);
    expect(screen.getByText('2 sessions')).toBeInTheDocument();
  });

  it('says while it reads, when it cannot, and when nothing passed', () => {
    const { rerender } = render(<MomentList {...base} />);
    expect(screen.getByRole('status')).toHaveTextContent('Reading the sessions…');

    rerender(<MomentList {...base} failed />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read the sessions.');

    rerender(<MomentList {...base} entries={[]} />);
    expect(screen.getByText('Nothing passed at this moment.')).toBeInTheDocument();
  });

  it('lets the moment go when released', () => {
    const onRelease = vi.fn();
    render(<MomentList {...base} entries={entries} onRelease={onRelease} />);

    fireEvent.click(screen.getByRole('button', { name: 'Release' }));
    expect(onRelease).toHaveBeenCalledOnce();
  });
});
