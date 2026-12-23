import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import {
  keyFixture,
  lapsingSeatFixture,
  pausedSeatFixture,
  pauseHandlers,
  resetPlanSeats,
  resetPlanTrends,
  seatFixture,
  strayFixture,
  trendsFixture,
} from '@/test-utils/handlers';
import { formatDateTime } from '@/lib/format';
import { NOW_MS } from '@/test-utils/time';
import { AccountRow } from './AccountRow';

const meta = {
  title: 'Pages/Accounts/Components/AccountRow',
  component: AccountRow,
  parameters: { layout: 'padded', msw: { handlers: [pauseHandlers.ok] } },
  args: {
    account: seatFixture,
    trends: trendsFixture.trends,
    span: { start: NOW_MS - 7 * 24 * 3_600_000, end: NOW_MS + 3 * 24 * 3_600_000 },
    now: NOW_MS,
    controls: true,
  },
  decorators: [
    Story => (
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AccountRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('article', { name: 'one@example.com' })).toBeInTheDocument();
    // Taking work is the normal state and says nothing.
    await expect(canvas.queryByText('active')).not.toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  },
};

export const Paused: Story = {
  args: { account: pausedSeatFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('paused')).toHaveAttribute('data-tone', 'warn');
    await expect(canvas.getByRole('button', { name: 'Resume' })).toBeVisible();
  },
};

export const Blocked: Story = {
  args: { account: { ...pausedSeatFixture, paused: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('blocked 2h')).toHaveAttribute('data-tone', 'danger');
  },
};

export const WithoutControls: Story = {
  args: { controls: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button', { name: /^(Pause|Resume)$/ })).not.toBeInTheDocument();
  },
};

export const NoBrokerCredential: Story = {
  args: { account: strayFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'codex@example.com' })).toHaveAttribute(
      'title',
      `pro · 1 saved reset; full reset expires ${formatDateTime(NOW_MS + 30 * 86_400_000)}, in 30d`
    );
    await expect(canvas.queryByRole('button', { name: /^(Pause|Resume)$/ })).not.toBeInTheDocument();
  },
};

export const ResetLapsing: Story = {
  args: { account: lapsingSeatFixture },
  play: async ({ canvas }) => {
    // Drawn on the lane where its deadline falls, with how long is left.
    await expect(canvas.getByTestId('lapsing')).toHaveTextContent('▲ full reset: spend in 12h');
  },
};

export const NoUsage: Story = {
  args: { account: keyFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('article')).toHaveTextContent('no usage reported');
  },
};

export const NearLimit: Story = {
  args: { account: { ...strayFixture, limits: [{ id: 'codex:7d', label: '7 days', usedFraction: 0.9 }] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('article')).toHaveAttribute('data-severity', 'warn');
    await expect(canvas.getByText('▲')).toBeVisible();
  },
};

export const Spent: Story = {
  args: { account: { ...strayFixture, limits: [{ id: 'codex:7d', label: '7 days', usedFraction: 1 }] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('article')).toHaveAttribute('data-severity', 'danger');
  },
};

export const NothingRecorded: Story = {
  args: { trends: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('article')).toHaveAttribute('data-chart', 'level');
    await expect(canvas.getByTestId('lane')).toHaveTextContent('Nothing recorded yet');
  },
};

export const LongIdentifiers: Story = {
  args: {
    account: {
      ...seatFixture,
      email: 'a.very.long.mailbox.name.that.keeps.going@a-long-subdomain.an-even-longer-domain.example.com',
      orgName: 'An Organisation With A Name Long Enough To Run Out Of Room On The Row',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  },
};

export const PausingInteraction: Story = {
  parameters: { msw: { handlers: [pauseHandlers.pending] } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Pause' }));
    // It turns at once, and holds still until the broker answers.
    await expect(await canvas.findByRole('button', { name: 'Resume' })).toBeDisabled();
  },
};

export const PauseFailedInteraction: Story = {
  parameters: { msw: { handlers: [pauseHandlers.refused] } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Pause' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not pause the account');
    await expect(canvas.getByRole('button', { name: 'Pause' })).toBeEnabled();
  },
};

export const PlanNextWindow: Story = {
  args: { account: resetPlanSeats.nextWindow, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent(
      'Week resets in 69m, then fills, then spends its full reset'
    );
  },
};

export const PlanFilling: Story = {
  args: { account: resetPlanSeats.filling, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('Filling to 98%, then spends its full reset');
  },
};

export const PlanFillingFirst: Story = {
  args: { account: resetPlanSeats.fillingFirst, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('Filling first to 98%, then spends its full reset');
  },
};

export const PlanDue: Story = {
  args: { account: resetPlanSeats.due, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('About to spend its full reset');
  },
};

export const PlanHeld: Story = {
  args: { account: resetPlanSeats.held, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('Full reset held: cooling down for 5h');
  },
};

export const PlanPaused: Story = {
  args: { account: resetPlanSeats.paused, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent(
      'Fills to 98% only once resumed, then spends its full reset'
    );
  },
};

export const PlanBlocked: Story = {
  args: { account: resetPlanSeats.blocked, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent(
      'Fills to 98% once unblocked, then spends its full reset'
    );
  },
};

export const PlanSpent: Story = {
  args: { account: resetPlanSeats.spent, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('Spent its full reset 12m ago');
  },
};

export const PlanOld: Story = {
  args: { account: resetPlanSeats.old, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent(
      'Filling first to 98%, then spends its full reset · plan 22m old'
    );
  },
};

export const PlanLongName: Story = {
  args: { account: resetPlanSeats.several, trends: resetPlanTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('row-plan')).toHaveTextContent('Filling first to 98%, then spends its full reset');
  },
};
