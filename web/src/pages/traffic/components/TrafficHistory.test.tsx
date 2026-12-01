import { describe, expect, it } from 'vitest';
import { render, screen, server } from '@/test-utils';
import { breakdownHandlers, trafficFixture } from '@/test-utils/handlers';
import { TrafficHistory } from './TrafficHistory';

describe('TrafficHistory', () => {
  it('draws the stretch by session, from the request log', async () => {
    server.use(breakdownHandlers.ok);
    render(<TrafficHistory traffic={trafficFixture} by="session" metric="cost" range="day" />);

    expect(
      await screen.findByRole('img', { name: 'Cost at API prices by quarter hour, last 24 hours, by session' })
    ).toBeInTheDocument();
    // Every session is drawn in a colour of its own, each one to pick and draw alone.
    expect(screen.getAllByRole('button')).toHaveLength(7);
  });

  it('draws the stretch by provider from the broker, with no request to the log', () => {
    render(<TrafficHistory traffic={trafficFixture} by="provider" metric="output" range="day" />);

    expect(
      screen.getByRole('img', { name: 'Tokens out by quarter hour, last 24 hours, by provider' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Anthropic/ })).toBeInTheDocument();
  });

  it('says it is loading, and when the log did not answer', async () => {
    server.use(breakdownHandlers.pending);
    const { unmount } = render(<TrafficHistory traffic={trafficFixture} by="client" metric="output" range="hour" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the breakdown…');
    unmount();

    server.use(breakdownHandlers.down);
    render(<TrafficHistory traffic={trafficFixture} by="client" metric="output" range="hour" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the breakdown.');
  });
});
