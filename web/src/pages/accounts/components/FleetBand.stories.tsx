import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import type { Pool } from '@/lib/pools';
import { breakdownHandlers, trafficFixture } from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { FleetBand } from './FleetBand';

const HOUR = 3_600_000;

const pools: Pool[] = [
  {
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
  {
    provider: 'openai-codex',
    limitId: 'codex:7d',
    label: '7 days',
    seats: 1,
    used: 0.22,
    usedFraction: 0.22,
    severity: 'normal',
    nextReset: at(45 * HOUR),
    staggered: false,
  },
  {
    provider: 'opencode-go',
    limitId: 'opencode:monthly',
    label: 'Monthly',
    seats: 1,
    used: 0.27,
    usedFraction: 0.27,
    severity: 'normal',
    nextReset: at(6 * 24 * HOUR),
    staggered: false,
  },
];

const meta = {
  title: 'Pages/Accounts/Components/FleetBand',
  component: FleetBand,
  args: { pools, traffic: trafficFixture, trafficStatus: 'success', now: NOW_MS },
  parameters: { layout: 'padded', msw: { handlers: [breakdownHandlers.ok] } },
} satisfies Meta<typeof FleetBand>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem', { name: /7 Day|7 days|Monthly/ })).toHaveLength(3);
    await expect(canvas.getByRole('region', { name: 'Traffic' })).toBeVisible();
  },
};

/** Whether each pool lasts: Claude wastes some, Codex runs out, OpenCode Go has no forecast. */
export const WithForecasts: Story = {
  args: {
    forecasts: new Map([
      [
        'anthropic',
        {
          provider: 'anthropic',
          limitId: 'anthropic:7d',
          seats: 8,
          seatsLeftOut: 0,
          horizonSeconds: 7 * 24 * 3600,
          ahead: 0.49,
          wasted: { p10: 0.15, p50: 0.22, p90: 0.3 },
        },
      ],
      [
        'openai-codex',
        {
          provider: 'openai-codex',
          limitId: 'codex:7d',
          seats: 1,
          seatsLeftOut: 0,
          horizonSeconds: 7 * 24 * 3600,
          ahead: 1,
          wasted: { p10: 0, p50: 0, p90: 0 },
          runOutAt: at(30 * HOUR),
        },
      ],
    ]),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('listitem', { name: /^Anthropic 7 Day/ })).toHaveTextContent('~22% wasted');
    await expect(canvas.getByRole('listitem', { name: /^OpenAI Codex 7 days/ })).toHaveTextContent('▲ out in 1d 6h');
    await expect(canvas.getByRole('listitem', { name: /^OpenCode Go Monthly/ })).not.toHaveTextContent('wasted');
  },
};

/** No broker: the totals have the band to themselves, and nothing is said about traffic. */
export const WithoutBroker: Story = {
  args: { traffic: { ...trafficFixture, available: false } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region', { name: 'Traffic' })).not.toBeInTheDocument();
  },
};

/** No account reports a window: the traffic has the band to itself. */
export const TrafficOnly: Story = {
  args: { pools: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('list', { name: 'Totals' })).not.toBeInTheDocument();
    await expect(canvas.getByRole('region', { name: 'Traffic' })).toBeVisible();
  },
};

export const Loading: Story = {
  args: { traffic: undefined, trafficStatus: 'pending' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading the traffic…');
  },
};

export const Error: Story = {
  args: { traffic: undefined, trafficStatus: 'error' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load the traffic.');
  },
};
