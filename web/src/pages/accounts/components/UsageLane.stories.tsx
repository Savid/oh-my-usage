import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import type { Account, UsageTrend } from '@/api';
import {
  keyFixture,
  pausedSeatFixture,
  seatFixture,
  strayFixture,
  trafficFixture,
  trendsFixture,
} from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { UsageLane } from './UsageLane';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A Codex week filling at two points an hour: at that pace it runs out a day before it resets. */
const climbing: Account = {
  ...strayFixture,
  limits: [
    { id: 'codex:7d', label: '7 days', usedFraction: 0.5, resetsAt: at(50 * HOUR), windowSeconds: 7 * 86_400 },
    {
      id: 'codex:5h',
      label: '5 hours',
      usedFraction: 0.64,
      resetsAt: at(2 * HOUR),
      windowSeconds: 5 * 3600,
    },
  ],
};

const climbingTrends: UsageTrend[] = [
  {
    accountId: strayFixture.id,
    limitId: 'codex:7d',
    // Nothing until yesterday, then two points an hour up to two hours ago.
    points: Array.from({ length: 24 }, (_, step) => ({
      at: at((step - 24) * 2 * HOUR),
      usedFraction: Math.round(Math.max(0, 0.5 - (24 - step) * 2 * 0.02) * 100) / 100,
    })),
  },
  {
    accountId: strayFixture.id,
    limitId: 'codex:5h',
    points: Array.from({ length: 60 }, (_, step) => ({
      at: at((step - 60) * 2 * HOUR),
      usedFraction: ((step * 37) % 100) / 100,
    })),
  },
];

const meta = {
  title: 'Pages/Accounts/Components/UsageLane',
  component: UsageLane,
  parameters: { layout: 'padded' },
  args: {
    account: seatFixture,
    trends: trendsFixture.trends,
    span: { start: NOW_MS - 7 * DAY, end: NOW_MS + 4 * DAY },
    now: NOW_MS,
    paused: false,
    onCursor: fn(),
  },
  decorators: [
    Story => (
      <div className="flex h-24 overflow-hidden rounded-md border border-border bg-surface">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UsageLane>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('reset')).toHaveTextContent('↻ 21h');
    await expect(canvas.getByTestId('forecast')).toBeInTheDocument();
  },
};

export const RunsOut: Story = {
  args: { account: climbing, trends: climbingTrends },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('runout')).toHaveTextContent('■ out 1d 1h');
    await expect(canvas.getByTestId('dead')).toBeInTheDocument();
  },
};

export const Paused: Story = {
  args: { account: pausedSeatFixture, paused: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('held')).toHaveTextContent('paused · holds');
  },
};

export const Blocked: Story = {
  args: { account: { ...pausedSeatFixture, paused: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('held')).toHaveTextContent('blocked 2h · holds');
  },
};

export const ResetBeyond: Story = {
  args: {
    account: {
      ...strayFixture,
      limits: [{ id: 'codex:30d', label: '30 days', usedFraction: 0.3, resetsAt: at(18 * DAY) }],
    },
    trends: [],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('reset')).toHaveTextContent('↻ in 18d →');
  },
};

export const NothingRecorded: Story = {
  args: { trends: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent('Nothing recorded yet');
  },
};

export const NoUsage: Story = {
  args: { account: keyFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent('No usage window reported');
  },
};

export const Traffic: Story = {
  args: { account: { ...keyFixture, provider: 'opencode-go' }, traffic: trafficFixture.hours },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent(/requests an hour/i);
  },
};

export const Cursor: Story = {
  args: { cursor: NOW_MS - 2 * DAY },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('cursor')).toHaveTextContent('%');
  },
};

export const CursorOnForecast: Story = {
  args: { account: climbing, trends: climbingTrends, cursor: NOW_MS + 12 * HOUR },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('cursor')).toHaveTextContent('74% forecast');
  },
};

export const PointingInteraction: Story = {
  play: async ({ args, canvas }) => {
    const target = canvas.getByTestId('lane').querySelector('rect[pointer-events="all"]')!;
    const box = target.getBoundingClientRect();
    fireEvent.pointerMove(target, { clientX: box.left + box.width / 2, clientY: box.top + 10 });
    await waitFor(() => expect(args.onCursor).toHaveBeenCalledWith(expect.any(Number)));
    fireEvent.pointerLeave(target);
    await expect(args.onCursor).toHaveBeenLastCalledWith(undefined);
  },
};
