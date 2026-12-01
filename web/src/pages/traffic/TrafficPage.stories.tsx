import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { AppShell } from '@/components/Layout/AppShell';
import {
  breakdownHandlers,
  configHandlers,
  showcaseHandlers,
  sessionsHandlers,
  trafficHandlers,
} from '@/test-utils/handlers';
import { TrafficPage } from './TrafficPage';
import { freezeClock } from '@/test-utils/time';

const meta = {
  title: 'Pages/Traffic/TrafficPage',
  component: TrafficPage,
  tags: ['!autodocs'],
  parameters: {
    layout: 'fullscreen',
    msw: { handlers: [configHandlers.ok, trafficHandlers.ok, sessionsHandlers.ok, breakdownHandlers.ok] },
  },
  decorators: [
    // The page as the app frames it; a story that draws the frame brings its own.
    (Story, { parameters }) =>
      parameters.shell === true ? (
        <Story />
      ) : (
        <div className="p-2 sm:p-3">
          <Story />
        </div>
      ),
  ],
  // The fixtures are built against NOW_MS, so the page reads its clock there; a
  // showcase builds its own against the real clock and says so.
  beforeEach: ({ parameters }) => (parameters.liveClock === true ? undefined : freezeClock()),
} satisfies Meta<typeof TrafficPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    const totals = await canvas.findByRole('region', { name: 'Totals' });
    await expect(within(totals).getByText('$249')).toBeInTheDocument();
    const history = canvas.getByRole('region', { name: 'History' });
    await expect(await within(history).findByRole('img', { name: /by session$/ })).toBeInTheDocument();
    const sessions = canvas.getByRole('region', { name: 'Sessions, last 7 days' });
    await expect(await within(sessions).findByRole('link', { name: 'T-01a22ffc-571c…' })).toBeInTheDocument();
  },
};

/**
 * The page in full use, in the app's frame: a week of traffic through the
 * gateway to Anthropic, OpenAI Codex, xAI, OpenCode Go and OpenRouter,
 * following the working day. Times count from when it opens.
 */
export const Showcase: Story = {
  parameters: { shell: true, liveClock: true, path: '/traffic', msw: { handlers: showcaseHandlers } },
  render: () => (
    <AppShell name="oh-my-usage" connection="live">
      <TrafficPage />
    </AppShell>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('region', { name: 'Totals' })).toBeInTheDocument();
    const history = canvas.getByRole('region', { name: 'History' });
    await expect(await within(history).findByRole('img', { name: /by session$/ })).toBeInTheDocument();
    const sessions = canvas.getByRole('region', { name: 'Sessions, last 7 days' });
    await expect(await within(sessions).findByRole('table')).toBeInTheDocument();
    // No bar of pages: the mark and the trail lead back.
    await expect(canvas.queryByRole('navigation')).not.toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'Accounts' })).toHaveAttribute('href', '/');
  },
};

/** Opened from the homepage with cost picked: every chart shows the cost. */
export const Cost: Story = {
  args: { metric: 'cost' },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('img', { name: 'Cost at API prices by minute, last hour, by session' })
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Cost/ })).toHaveAttribute('aria-pressed', 'true');
  },
};

/** The cache share: one bar a step for all groups, from nothing to all of it. */
export const Cached: Story = {
  args: { metric: 'cache' },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('img', { name: 'Share read from a cache by minute, last hour, by session' })
    ).toBeVisible();
  },
};

export const Loading: Story = {
  parameters: {
    msw: { handlers: [configHandlers.ok, trafficHandlers.pending, sessionsHandlers.ok, breakdownHandlers.ok] },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading the traffic…');
  },
};

export const Empty: Story = {
  parameters: {
    msw: {
      handlers: [configHandlers.ok, trafficHandlers.quiet, sessionsHandlers.unavailable, breakdownHandlers.unavailable],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Nothing passed in this stretch.')).toBeInTheDocument();
  },
};

export const Unreachable: Story = {
  parameters: {
    msw: { handlers: [configHandlers.ok, trafficHandlers.down, sessionsHandlers.ok, breakdownHandlers.ok] },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not reach oh-my-usage');
  },
};

export const BrokerUnreachable: Story = {
  parameters: {
    msw: { handlers: [configHandlers.ok, trafficHandlers.stale, sessionsHandlers.ok, breakdownHandlers.ok] },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('The broker is not answering');
  },
};

/** A stock omp gateway keeps no request log, so there are no sessions to list. */
export const WithoutRequestLog: Story = {
  parameters: {
    msw: {
      handlers: [configHandlers.ok, trafficHandlers.ok, sessionsHandlers.unavailable, breakdownHandlers.unavailable],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/this gateway keeps none/)).toBeInTheDocument();
  },
};

export const WithoutBroker: Story = {
  parameters: {
    msw: {
      handlers: [configHandlers.readOnly, trafficHandlers.unavailable, sessionsHandlers.ok, breakdownHandlers.ok],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/none is configured/)).toBeInTheDocument();
  },
};
