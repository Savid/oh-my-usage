import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, server, within } from '@/test-utils';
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

describe('LiveTraffic', () => {
  // A gateway without its request log: the traffic is by provider, as the broker counts it.
  beforeEach(() => {
    server.use(breakdownHandlers.unavailable);
  });

  it("leads with the rate now and each provider's part of it, over the last ten minutes", () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} monthlyUsd={780} now={NOW_MS} />);

    const view = liveView(trafficFixture.live);
    const total = Math.round(view.totals.at(-1) ?? 0);
    expect(rate()).toBe(total.toLocaleString('en-US'));
    expect(screen.getByText('tokens out a second')).toBeInTheDocument();
    // The heading leads to the Traffic page, and takes the choice along.
    expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/traffic?metric=output&by=provider');
    expect(screen.getByText('Live')).toHaveAttribute('data-status', 'live');
    expect(screen.getByText(/read 8s ago · last 10 min/)).toBeInTheDocument();

    const legend = within(screen.getByRole('list', { name: 'By provider' })).getAllByRole('listitem');
    expect(legend.map(item => item.textContent)).toEqual([
      expect.stringMatching(/^Anthropic[\d,]+\/s$/),
      expect.stringMatching(/^OpenAI Codex[\d,]+\/s$/),
    ]);
    expect(container.querySelector('[data-chart]')).toHaveAttribute('data-chart', 'live');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds up the last hour, day and week at API prices, and weighs the week against the subscriptions', () => {
    render(<LiveTraffic traffic={trafficFixture} monthlyUsd={780} now={NOW_MS} />);

    // $780 a month is $180 a week; the week's traffic at API prices is $1,786.
    expect(screen.getByText('$249').parentElement).toHaveTextContent(
      '$249 last hour · 24h $1,068 · 7d $1,786 at API prices · 9.9× the subscriptions'
    );
  });

  it('shows the cache in place of the value when nothing is priced', () => {
    render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);

    expect(screen.queryByText(/the subscriptions/)).not.toBeInTheDocument();
    expect(screen.getByText('$249').parentElement).toHaveTextContent(/at API prices · \d+% cached$/);
  });

  it('shows the last hour by minute until a minute is live', () => {
    render(<LiveTraffic traffic={warmingTrafficFixture} now={NOW_MS} />);

    expect(screen.getByText(/last hour by minute/)).toBeInTheDocument();
    const minutes = liveView(warmingTrafficFixture.minutes);
    expect(rate()).toBe(Math.round(minutes.totals.at(-1) ?? 0).toLocaleString('en-US'));
  });

  it('reads the point under the pointer, and lets go when it leaves', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);
    const chart = container.querySelector<HTMLElement>('[data-chart]');
    if (!chart) throw new Error('no chart');
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 100));

    // The chart shows ten minutes, its newest point 1.5% short of the right edge: halfway across is
    // 48.5% of ten minutes before it, 291 seconds, and the nearest point is 58 steps of five back.
    fireEvent.pointerMove(chart, { clientX: 500 });

    const view = liveView(trafficFixture.live);
    const index = view.times.length - 1 - 58;
    expect(screen.getByText(/5m before · click to pin$/)).toBeInTheDocument();
    expect(rate()).toBe(Math.round(view.totals[index] ?? 0).toLocaleString('en-US'));
    expect(container.querySelector('[data-testid="crosshair"]')).toBeInTheDocument();

    fireEvent.pointerLeave(chart);
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="crosshair"]')).not.toBeInTheDocument();
  });

  it('pins the moment clicked, holds it as the pointer moves, and lets go when released or clicked again', () => {
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);
    const chart = container.querySelector<HTMLElement>('[data-chart]');
    if (!chart) throw new Error('no chart');
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 100));

    const view = liveView(trafficFixture.live);
    const index = view.times.length - 1 - 58;
    fireEvent.click(chart, { clientX: 500 });

    expect(screen.getByText('Pinned')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="crosshair"]')).toHaveAttribute('data-pinned', 'true');
    // Moving on, and leaving, does not move the pin.
    fireEvent.pointerMove(chart, { clientX: 900 });
    fireEvent.pointerLeave(chart);
    expect(rate()).toBe(Math.round(view.totals[index] ?? 0).toLocaleString('en-US'));

    fireEvent.click(screen.getByRole('button', { name: 'Release' }));
    expect(screen.queryByText('Pinned')).not.toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();

    // A click on the chart while pinned lets go too.
    fireEvent.click(chart, { clientX: 500 });
    fireEvent.click(chart, { clientX: 700 });
    expect(screen.queryByText('Pinned')).not.toBeInTheDocument();
  });

  it('switches what it shows, each choice with its figure now', () => {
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
    const legend = within(screen.getByRole('list', { name: 'By provider' })).getAllByRole('listitem');
    expect(legend[0]).toHaveTextContent(/^Anthropic\$[\d.]+\/h$/);
    expect(container.querySelector('path[data-provider="anthropic"]')).toHaveClass('stroke-anthropic');

    // The cache is a share: one line for all providers, and each provider's own share.
    fireEvent.click(screen.getByRole('button', { name: /^Cached/ }));
    expect(screen.getByText('of input read from a cache')).toBeInTheDocument();
    expect(container.querySelectorAll('path[data-provider]')).toHaveLength(1);
    expect(container.querySelector('path[data-provider=""]')).toHaveClass('stroke-meter');
    expect(within(screen.getByRole('list', { name: 'By provider' })).getAllByRole('listitem')[0]).toHaveTextContent(
      /\d+%$/
    );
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
    expect(screen.queryByRole('list', { name: 'By provider' })).not.toBeInTheDocument();
    expect(container.querySelector('[data-chart]')).not.toBeInTheDocument();
  });

  it('reads a quiet gateway as quiet: nothing a second, along a flat line', () => {
    const { container } = render(<LiveTraffic traffic={quietTrafficFixture} now={NOW_MS} />);

    expect(rate()).toBe('0');
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="baseline"]')).toBeInTheDocument();
  });
});

describe('LiveTraffic by session and client', () => {
  it('opens by session when the gateway keeps its log, naming the busiest on their chips', async () => {
    server.use(breakdownHandlers.ok);
    render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} />);

    const sessions = await screen.findByRole('list', { name: 'By session' });
    // The busiest now, which the chips name by their short ids.
    expect(within(sessions).getAllByText(/…$/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/traffic?metric=output&by=session');

    fireEvent.click(screen.getByRole('button', { name: 'Clients' }));
    const clients = await screen.findByRole('list', { name: 'By client' });
    expect(within(clients).getByText('omp-key-proxy')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
    expect(await screen.findByRole('list', { name: 'By provider' })).toBeInTheDocument();
  });

  it('keeps to providers, without a switch, when the gateway keeps no log or does not answer', async () => {
    server.use(breakdownHandlers.down);
    render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} by="session" />);

    expect(await screen.findByRole('list', { name: 'By provider' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Break the traffic down by' })).not.toBeInTheDocument();
  });
});

describe('LiveTraffic pinned by session', () => {
  it("names every session at the pinned moment, each chip leading to the session's page", async () => {
    server.use(breakdownHandlers.ok);
    const { container } = render(<LiveTraffic traffic={trafficFixture} now={NOW_MS} variant="page" />);
    await screen.findByRole('list', { name: 'By session' });

    const chart = container.querySelector<HTMLElement>('[data-chart]');
    if (!chart) throw new Error('no chart');
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 100));
    fireEvent.click(chart, { clientX: 400 });

    const chips = within(screen.getByRole('list', { name: 'By session' }));
    // Pinned, no group is left to "+N more".
    expect(chips.queryByText(/more/)).not.toBeInTheDocument();
    const links = chips.getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]).toHaveAttribute('href', expect.stringMatching(/^\/sessions\/[a-z-]+\//));
    expect(links[0]).toHaveAccessibleName(/^Open session/);
  });
});
