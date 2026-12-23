import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import type { PoolForecast } from '@/api';
import { at, NOW_MS } from '@/test-utils/time';
import { PoolMeter } from './PoolMeter';

const HOUR = 3_600_000;

/** The server's simulation of the pool, wasting about a quarter of a week. */
const simulated: PoolForecast = {
  provider: 'anthropic',
  limitId: 'anthropic:7d',
  seats: 8,
  seatsLeftOut: 0,
  horizonSeconds: 7 * 24 * 3600,
  ahead: 0.61,
  wasted: { p10: 0.19, p50: 0.27, p90: 0.34 },
};

const meta = {
  title: 'Pages/Accounts/Components/PoolMeter',
  component: PoolMeter,
  args: {
    pool: {
      provider: 'anthropic',
      limitId: 'anthropic:7d',
      label: '7 Day',
      seats: 8,
      used: 3.4,
      usedFraction: 0.42,
      severity: 'normal',
      nextReset: at(2 * HOUR),
      staggered: true,
    },
    now: NOW_MS,
    forecast: simulated,
  },
  decorators: [
    Story => (
      <ul className="w-120 max-w-full rounded-md border border-border bg-surface px-4 py-3">
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof PoolMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Some of the week will reset unused: a quiet word, the range on hover. */
export const Default: Story = {
  play: async ({ canvas }) => {
    const line = canvas.getByRole('listitem');
    await expect(canvas.getByText('7 Day · 8 seats · next reset in 2h')).toHaveClass('sr-only');
    await expect(line).toHaveTextContent('42%');
    await expect(canvas.getByTestId('verdict')).toHaveTextContent('~27% wasted');
    await expect(canvas.getByTestId('pool-forecast')).toBeInTheDocument();
  },
};

/** Next to nothing goes unused. */
export const OnPace: Story = {
  args: { forecast: { ...simulated, wasted: { p10: 0, p50: 0.02, p90: 0.06 } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('verdict')).toHaveTextContent(/^on pace/);
  },
};

/** Most of it goes unused: capacity paid for and idle, flagged in a word and a mark. */
export const MuchWasted: Story = {
  args: { forecast: { ...simulated, ahead: 0.45, wasted: { p10: 0.52, p50: 0.63, p90: 0.71 } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('verdict')).toHaveTextContent(/^▼ ~63% wasted/);
  },
};

/** Every seat spent before resets bring capacity back: a word and a mark in the warning colour. */
export const RunningOut: Story = {
  args: {
    pool: {
      provider: 'openai-codex',
      limitId: 'codex:7d',
      label: '7 days',
      seats: 1,
      used: 0.82,
      usedFraction: 0.82,
      severity: 'warn',
      nextReset: at(60 * HOUR),
      staggered: false,
    },
    forecast: { ...simulated, ahead: 1, wasted: { p10: 0, p50: 0, p90: 0 }, runOutAt: at(56 * HOUR) },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('verdict')).toHaveTextContent(/^▲ out in 2d 8h/);
    await expect(canvas.getByTestId('pool-forecast')).toHaveClass('fill-warn');
  },
};

/** Only busy demand runs it dry. */
export const MayRunOut: Story = {
  args: { forecast: { ...simulated, mayRunOutAt: at(80 * HOUR) } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('verdict')).toHaveTextContent(/^▲ may run out/);
  },
};

export const NearLimit: Story = {
  args: { pool: { ...meta.args.pool, used: 7, usedFraction: 0.87, severity: 'warn' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('used, near limit')).toBeInTheDocument();
  },
};

export const Spent: Story = {
  args: { pool: { ...meta.args.pool, used: 8, usedFraction: 1, severity: 'danger' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('used, spent')).toBeInTheDocument();
  },
};

/**
 * No forecast: too little history, old usage, or the forecasts not read. No
 * verdict is made up, and the meter does not run on.
 */
export const NoForecast: Story = {
  args: { forecast: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByTestId('pool-forecast')).not.toBeInTheDocument();
    await expect(canvas.queryByTestId('verdict')).not.toBeInTheDocument();
  },
};

/** No account gave a reset time: the name says nothing of one. */
export const NoReset: Story = {
  args: { pool: { ...meta.args.pool, nextReset: undefined, staggered: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('7 Day · 8 seats')).toHaveClass('sr-only');
  },
};

/** A long provider name gives way to the verdict; the line stays one line. */
export const LongName: Story = {
  args: {
    pool: {
      ...meta.args.pool,
      provider: 'xiaomi-token-plan-ams',
      label: 'Monthly token allowance',
      seats: 12,
    },
    forecast: { ...simulated, runOutAt: at(56 * HOUR) },
  },
  play: async ({ canvas }) => {
    const line = canvas.getByRole('listitem');
    await expect(line.getBoundingClientRect().height).toBeLessThan(40);
  },
};
