import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, server, within } from '@/test-utils';
import { breakdownHandlers, sessionsHandlers, trafficHandlers } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { TrafficPage } from './TrafficPage';

describe('TrafficPage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens live, then the totals, the history by session with its legend, and the sessions', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    server.use(trafficHandlers.ok, sessionsHandlers.ok, breakdownHandlers.ok);
    render(<TrafficPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Traffic' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Live' })).toBeInTheDocument();

    const totals = within(screen.getByRole('region', { name: 'Totals' }));
    expect(totals.getAllByRole('term').map(term => term.textContent)).toEqual(['Last hour', '24 hours', '7 days']);
    expect(totals.getByText('$249')).toBeInTheDocument();

    // The gateway keeps its log, so the history is by session, the hour by minute.
    const history = within(screen.getByRole('region', { name: 'History' }));
    expect(
      await history.findByRole('img', { name: 'Tokens out by minute, last hour, by session' })
    ).toBeInTheDocument();
    const rows = within(history.getByRole('table')).getAllByRole('row');
    // A header and every session the stretch saw, the costliest first.
    expect(rows).toHaveLength(8);
    expect(within(rows[1]!).getByRole('button', { name: /^T-01a22ffc-571c…/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(within(rows[1]!).getByRole('link', { name: 'Open session T-01a22ffc-571c…' })).toHaveAttribute(
      'href',
      '/sessions/amp/T-01a22ffc-571c-7628-8229-fd8109e1a25f'
    );

    expect(
      within(screen.getByRole('region', { name: 'Sessions, last 7 days' })).getByRole('table')
    ).toBeInTheDocument();
  });

  it('shows one group alone when its legend line is picked, and all again when it is picked again', async () => {
    server.use(trafficHandlers.ok, sessionsHandlers.ok, breakdownHandlers.ok);
    render(<TrafficPage />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    const first = await history.findByRole('button', { name: /T-01a22ffc-571c…/ });
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(history.getByText('Drawing one alone: pick it again to draw them all.')).toBeInTheDocument();
    // The chart's legend now names that session alone.
    expect(within(history.getByRole('figure')).queryByText('Claude Code')).not.toBeInTheDocument();

    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'false');
  });

  it('pins a bar of the history and lists every session in it, highest first, until released', async () => {
    server.use(trafficHandlers.ok, sessionsHandlers.ok, breakdownHandlers.ok);
    render(<TrafficPage />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    await history.findByRole('img', { name: /by session$/ });
    const plot = history.getByTestId('plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 80));
    fireEvent.click(plot, { clientX: 305 });

    const list = within(await screen.findByRole('region', { name: /^Pinned at \d{2}:\d{2}–\d{2}:\d{2}$/ }));
    const links = await list.findAllByRole('link');
    expect(links.length).toBeGreaterThan(1);
    expect(list.queryByText(/^Other/)).not.toBeInTheDocument();
    expect(history.getByText(/^Pinned /)).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();
  });

  it('redraws the history for the stretch picked, and breaks it down as the page is told', async () => {
    const picked: string[] = [];
    server.use(trafficHandlers.ok, sessionsHandlers.ok, breakdownHandlers.ok);
    render(<TrafficPage metric="cost" by="client" onBy={by => picked.push(by)} />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    expect(
      await history.findByRole('img', { name: 'Cost at API prices by minute, last hour, by client' })
    ).toBeInTheDocument();
    expect(history.getByRole('button', { name: /^omp-key-proxy/ })).toBeInTheDocument();

    fireEvent.click(history.getByRole('button', { name: 'Week' }));
    expect(
      await history.findByRole('img', { name: 'Cost at API prices by hour, last 7 days, by client' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
    expect(picked).toEqual(['provider']);
  });

  it('breaks the traffic down by provider when the gateway keeps no request log', async () => {
    server.use(trafficHandlers.ok, sessionsHandlers.unavailable, breakdownHandlers.unavailable);
    render(<TrafficPage by="session" />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    expect(
      await history.findByRole('img', { name: 'Tokens out by minute, last hour, by provider' })
    ).toBeInTheDocument();
    expect(history.getByRole('button', { name: /Anthropic/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Break the traffic down by' })).not.toBeInTheDocument();

    const sessions = within(screen.getByRole('region', { name: 'Sessions, last 7 days' }));
    expect(await sessions.findByText(/this gateway keeps none/)).toBeInTheDocument();
  });

  it('marks the estimated stretch of a week by provider', async () => {
    server.use(trafficHandlers.ok, sessionsHandlers.unavailable, breakdownHandlers.unavailable);
    render(<TrafficPage />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    fireEvent.click(history.getByRole('button', { name: 'Week' }));
    expect(await history.findByText(/^Measured since 2[34] Sept?, \d{2}:\d{2}\./)).toBeInTheDocument();
  });

  it('says while it is loading', () => {
    server.use(trafficHandlers.pending, sessionsHandlers.ok);
    render(<TrafficPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading the traffic…');
  });

  it('says when the daemon cannot be reached', async () => {
    server.use(trafficHandlers.down, sessionsHandlers.ok);
    render(<TrafficPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach oh-my-usage');
  });

  it('says what is missing when no broker is configured, and still lists the sessions', async () => {
    server.use(trafficHandlers.unavailable, sessionsHandlers.ok);
    render(<TrafficPage />);

    expect(
      await screen.findByText(/Traffic is read from the omp auth broker, and none is configured\./)
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totals' })).not.toBeInTheDocument();
    const sessions = within(screen.getByRole('region', { name: 'Sessions, last 7 days' }));
    expect(await sessions.findByRole('table')).toBeInTheDocument();
  });

  it('keeps the last traffic and says so when the broker stops answering', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    server.use(trafficHandlers.stale, sessionsHandlers.unavailable, breakdownHandlers.unavailable);
    render(<TrafficPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The broker is not answering, so this is not current: last read 12m ago. GET /v1/usage/clients: connection refused'
    );
    expect(screen.getByRole('region', { name: 'Totals' })).toBeInTheDocument();
  });

  it('shows a broker with nothing passing through it', async () => {
    server.use(trafficHandlers.quiet, sessionsHandlers.unavailable, breakdownHandlers.unavailable);
    render(<TrafficPage />);

    const history = within(await screen.findByRole('region', { name: 'History' }));
    expect(await history.findByText('Nothing passed in this stretch.')).toBeInTheDocument();
    expect(history.getByText('No traffic in this period.')).toBeInTheDocument();
  });
});
