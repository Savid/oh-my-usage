import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, server, waitFor, within } from '@/test-utils';
import {
  breakdownHandlers,
  quietTrafficFixture,
  staleTrafficFixture,
  trafficFixture,
  warmingTrafficFixture,
} from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { liveView } from '@/lib/live';
import { LiveTraffic } from './LiveTraffic';

/** The figure as assistive technology reads it: the digits drawn beside it are hidden. */
function rate(): string {
  return screen.getByText(/^\$?[\d,.]+[KM%]?$/, { selector: '.sr-only' }).textContent ?? '';
}

/** The chart, a thousand pixels wide, to point at and click. */
function chartOf(container: HTMLElement): HTMLElement {
  const chart = container.querySelector<HTMLElement>('[data-chart]');
  if (!chart) throw new Error('no chart');
  vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 100));
  return chart;
}

/** The list of the pinned moment. */
function pinnedList(): HTMLElement {
  return screen.getByRole('region', { name: /^Pinned at / });
}

describe('LiveTraffic', () => {
  // A gateway without its request log: the traffic is by provider, as the broker counts it.
  beforeEach(() => {
    server.use(breakdownHandlers.unavailable);
  });

  it('leads with the rate now over the last ten minutes, and names no group until a moment is pinned', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);

    const view = liveView(trafficFixture.live);
    const total = Math.round(view.totals.at(-1) ?? 0);
    expect(rate()).toBe(total.toLocaleString('en-US'));
    expect(screen.getByText('tokens out a second')).toBeInTheDocument();
    // The heading leads to the Traffic page, and takes the choice along.
    expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/traffic?metric=output&by=provider');
    expect(screen.getByText('Live')).toHaveAttribute('data-status', 'live');
    // Live is said by the dot: the reading's age only when it is late.
    expect(screen.getByText('last 10 min')).toBeInTheDocument();
    expect(screen.queryByText(/read \d+s ago/)).not.toBeInTheDocument();
    // What it came to at API prices is the Traffic page's to say.
    expect(screen.queryByText(/at API prices/)).not.toBeInTheDocument();

    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();
    expect(container.querySelector('[data-chart]')).toHaveAttribute('data-chart', 'live');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the last hour by minute until a minute is live', () => {
    render(<LiveTraffic traffic={warmingTrafficFixture} now={NOW_MS} />);

    expect(screen.getByText(/last hour by minute/)).toBeInTheDocument();
    const minutes = liveView(warmingTrafficFixture.minutes);
    expect(rate()).toBe(Math.round(minutes.totals.at(-1) ?? 0).toLocaleString('en-US'));
  });

  it('reads the point under the pointer, and lets go when it leaves', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);
    const chart = chartOf(container);

    // The chart shows ten minutes, its newest point 1.5% short of the right edge: halfway across is
    // 48.5% of ten minutes before it, 291 seconds, and the nearest point is 58 steps of five back.
    fireEvent.pointerMove(chart, { clientX: 500 });

    const view = liveView(trafficFixture.live);
    const index = view.times.length - 1 - 58;
    expect(screen.getByText(/5m before · click to pin$/)).toBeInTheDocument();
    expect(rate()).toBe(Math.round(view.totals[index] ?? 0).toLocaleString('en-US'));
    expect(container.querySelector('[data-testid="crosshair"]')).toBeInTheDocument();
    // Pointing names no group: that is for a pinned moment.
    expect(screen.queryByRole('region', { name: /^Pinned at / })).not.toBeInTheDocument();

    fireEvent.pointerLeave(chart);
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="crosshair"]')).not.toBeInTheDocument();
  });

  it('pins the moment clicked, listing every provider at it, highest first, until released', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);
    const chart = chartOf(container);

    const view = liveView(trafficFixture.live);
    const index = view.times.length - 1 - 58;
    fireEvent.click(chart, { clientX: 500 });

    expect(screen.getByText('Pinned')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="crosshair"]')).toHaveAttribute('data-pinned', 'true');
    const rows = within(pinnedList()).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      expect.stringMatching(/^Anthropic[\d,]+\/s$/),
      expect.stringMatching(/^OpenAI Codex[\d,]+\/s$/),
    ]);
    expect(within(pinnedList()).getByText(/^2 providers/)).toHaveTextContent(/^2 providers · [\d,]+\/s$/);

    // Moving on, and leaving, does not move the pin.
    fireEvent.pointerMove(chart, { clientX: 900 });
    fireEvent.pointerLeave(chart);
    expect(rate()).toBe(Math.round(view.totals[index] ?? 0).toLocaleString('en-US'));

    fireEvent.click(within(pinnedList()).getByRole('button', { name: 'Release' }));
    expect(screen.queryByText('Pinned')).not.toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();

    // A click on the chart while pinned lets go, and so does Escape.
    fireEvent.click(chart, { clientX: 500 });
    fireEvent.click(chart, { clientX: 700 });
    expect(screen.queryByText('Pinned')).not.toBeInTheDocument();
    fireEvent.click(chart, { clientX: 500 });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Pinned')).not.toBeInTheDocument();
  });

  it('switches what it shows, each choice with its figure now, and the pinned list with it', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);

    const choices = within(screen.getByRole('group', { name: 'Show' })).getAllByRole('button');
    expect(choices.map(choice => choice.textContent)).toEqual([
      expect.stringMatching(/^Out[\d,.K]+\/s$/),
      expect.stringMatching(/^In[\d,.KM]+\/s$/),
      expect.stringMatching(/^Cached\d+%$/),
      expect.stringMatching(/^Cost\$[\d,.]+\/h$/),
      expect.stringMatching(/^Requests[\d,.]+\/min$/),
    ]);
    expect(screen.getByRole('button', { name: /^Out/ })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /^Cost/ }));

    expect(screen.getByRole('button', { name: /^Cost/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('an hour at API prices')).toBeInTheDocument();
    const cost = liveView(trafficFixture.live, 'cost');
    expect(rate()).toBe(`$${(cost.totals.at(-1) ?? 0).toFixed(2)}`);
    expect(container.querySelector('path[data-provider="anthropic"]')).toHaveClass('stroke-anthropic');
    fireEvent.click(chartOf(container), { clientX: 500 });
    expect(within(pinnedList()).getAllByRole('listitem')[0]).toHaveTextContent(/^Anthropic\$[\d.]+\/h$/);

    // The cache is a share: one line for all providers, each provider's own share listed, not added up.
    fireEvent.click(screen.getByRole('button', { name: /^Cached/ }));
    expect(screen.getByText('of input read from a cache')).toBeInTheDocument();
    expect(container.querySelectorAll('path[data-provider]')).toHaveLength(1);
    expect(container.querySelector('path[data-provider=""]')).toHaveClass('stroke-meter');
    expect(within(pinnedList()).getAllByRole('listitem')[0]).toHaveTextContent(/\d+%$/);
    expect(within(pinnedList()).getByText('2 providers')).toBeInTheDocument();
  });

  it('says when the broker stopped answering and how old the figures are', () => {
    render(<LiveTraffic traffic={staleTrafficFixture} now={NOW_MS} />);

    expect(screen.getByText('Not current')).toHaveAttribute('data-status', 'down');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The broker is not answering, so this is not current: last read 12m ago. GET /v1/usage/clients: connection refused'
    );
  });

  it('calls out traffic that has not been read for a while', () => {
    render(<LiveTraffic traffic={{ ...trafficFixture, updatedAt: at(-5 * 60_000) }} now={NOW_MS} />);

    expect(screen.getByText('Stale')).toHaveAttribute('data-status', 'stale');
    expect(screen.getByText(/read 5m ago/)).toBeInTheDocument();
  });

  it('waits for the first reading, and reads nothing as nothing', () => {
    const { container } = render(
      <LiveTraffic traffic={{ ...quietTrafficFixture, updatedAt: undefined }} now={NOW_MS} />
    );

    expect(screen.getByText('Waiting')).toHaveAttribute('data-status', 'waiting');
    expect(screen.getByText(/no reading yet/)).toBeInTheDocument();
    expect(rate()).toBe('0');
    expect(container.querySelector('[data-chart]')).not.toBeInTheDocument();
  });

  it('reads a quiet gateway as quiet: nothing a second, along a flat line, and nothing at a moment', () => {
    const { container } = render(<LiveTraffic traffic={quietTrafficFixture} now={NOW_MS} />);

    expect(rate()).toBe('0');
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="baseline"]')).toBeInTheDocument();
    fireEvent.click(chartOf(container), { clientX: 500 });
    expect(within(pinnedList()).getByText('Nothing passed at this moment.')).toBeInTheDocument();
  });
});

describe('LiveTraffic by session and client', () => {
  it('opens by session when the gateway keeps its log, its switch beside the heading', async () => {
    server.use(breakdownHandlers.ok);
    render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);

    const groupings = within(await screen.findByRole('group', { name: 'Break the traffic down by' }));
    expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/traffic?metric=output&by=session');
    expect(groupings.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(groupings.getByRole('button', { name: 'Clients' }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/traffic?metric=output&by=client')
    );
  });

  it('keeps to providers, without a switch, when the gateway keeps no log or does not answer', async () => {
    server.use(breakdownHandlers.down);
    render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} by="session" />);

    expect(await screen.findByRole('link', { name: 'Traffic' })).toHaveAttribute(
      'href',
      '/traffic?metric=output&by=provider'
    );
    expect(screen.queryByRole('group', { name: 'Break the traffic down by' })).not.toBeInTheDocument();
  });
});

describe('LiveTraffic pinned by session', () => {
  it('lists every session at the pinned moment, highest first, none added up, each leading to its page', async () => {
    server.use(breakdownHandlers.ok);
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} variant="page" />);
    expect(await screen.findByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chartOf(container), { clientX: 400 });
    const list = within(pinnedList());
    const links = await list.findAllByRole('link');

    // Every session with traffic at the moment: there is no Other and no "+N more".
    expect(links.length).toBeGreaterThan(4);
    expect(list.queryByText(/^Other|more/)).not.toBeInTheDocument();
    expect(links[0]).toHaveAttribute('href', expect.stringMatching(/^\/sessions\/[a-z-]+\//));
    expect(links[0]).toHaveAccessibleName(/^Open session/);
    const figures = links.map(link =>
      Number((/([\d,]+)\/s/.exec(link.textContent ?? '')?.[1] ?? '').replace(/,/g, ''))
    );
    expect(figures).toEqual([...figures].sort((one, other) => other - one));
  });

  it('says when the sessions at the moment cannot be read', async () => {
    server.use(breakdownHandlers.spanDown);
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);
    expect(await screen.findByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chartOf(container), { clientX: 400 });
    expect(await within(pinnedList()).findByRole('alert')).toHaveTextContent('Could not read the sessions.');
  });
});
