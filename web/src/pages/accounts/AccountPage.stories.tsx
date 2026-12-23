import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import {
  accountsHandlers,
  breakdownHandlers,
  configHandlers,
  forecastsHandlers,
  historyHandlers,
  sessionsHandlers,
  trendsHandlers,
  pausedSeatFixture,
  resetPlanSeats,
  resetPlansHandlers,
  seatFixture,
} from '@/test-utils/handlers';
import { AccountPage } from './AccountPage';

/** What the account answered, from the gateway's request log. */
const logged = [sessionsHandlers.ok, breakdownHandlers.ok];
import { freezeClock } from '@/test-utils/time';

const meta = {
  title: 'Pages/Accounts/AccountPage',
  component: AccountPage,
  tags: ['!autodocs'],
  parameters: {
    layout: 'fullscreen',
    msw: {
      handlers: [
        configHandlers.ok,
        accountsHandlers.ok,
        historyHandlers.ok,
        trendsHandlers.ok,
        forecastsHandlers.ok,
        ...logged,
      ],
    },
  },
  args: { accountId: seatFixture.id },
  // The fixtures are built against NOW_MS, so the page reads its clock there; a
  // showcase builds its own against the real clock and says so.
  beforeEach: ({ parameters }) => (parameters.liveClock === true ? undefined : freezeClock()),
} satisfies Meta<typeof AccountPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { level: 2, name: 'one@example.com' })).toBeInTheDocument();
    await expect(await canvas.findByRole('img', { name: 'Used share of each limit over time' })).toBeInTheDocument();
  },
};

/** With its traffic by session over the day and the sessions it served, each its own. */
export const WithTraffic: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('img', { name: /by quarter hour, last 24 hours, by session$/ })).toBeVisible();
    await expect(await canvas.findByRole('region', { name: 'Sessions answered by this account' })).toBeVisible();
  },
};

/** A stock gateway keeps no request log: the account's traffic says so, once. */
export const WithoutRequestLog: Story = {
  parameters: {
    msw: {
      handlers: [
        configHandlers.ok,
        accountsHandlers.ok,
        historyHandlers.ok,
        trendsHandlers.ok,
        forecastsHandlers.ok,
        sessionsHandlers.unavailable,
        breakdownHandlers.unavailable,
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/this gateway keeps none/)).toBeVisible();
  },
};

/** Its week ends by itself first, then it fills, then the gateway spends its saved reset. */
export const PlannedReset: Story = {
  args: { accountId: resetPlanSeats.nextWindow.id },
  parameters: {
    msw: { handlers: [configHandlers.ok, ...resetPlansHandlers, historyHandlers.ok, ...logged] },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('region', { name: 'What happens next' })).toBeVisible();
    await expect(canvas.getByText(/the gateway plans to spend it/)).toBeVisible();
  },
};

export const Paused: Story = {
  args: { accountId: pausedSeatFixture.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
  },
};

export const Loading: Story = {
  parameters: {
    msw: {
      handlers: [
        configHandlers.ok,
        accountsHandlers.pending,
        historyHandlers.pending,
        trendsHandlers.ok,
        forecastsHandlers.ok,
        ...logged,
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('status')).toHaveLength(2);
  },
};

export const NoHistory: Story = {
  parameters: {
    msw: {
      handlers: [
        configHandlers.ok,
        accountsHandlers.ok,
        historyHandlers.empty,
        trendsHandlers.ok,
        forecastsHandlers.ok,
        ...logged,
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No usage has been recorded in this period yet.')).toBeInTheDocument();
  },
};

export const Unreachable: Story = {
  parameters: {
    msw: {
      handlers: [
        configHandlers.ok,
        accountsHandlers.down,
        historyHandlers.down,
        trendsHandlers.ok,
        forecastsHandlers.ok,
        ...logged,
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Could not reach oh-my-usage')).toBeInTheDocument();
    await expect(await canvas.findByText('Could not load the usage history.')).toBeInTheDocument();
  },
};

export const UnknownAccount: Story = {
  args: { accountId: '00000000000000ff' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('The gateway no longer reports this account.')).toBeInTheDocument();
  },
};
