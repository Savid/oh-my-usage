import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { breakdownHandlers, trafficFixture } from '@/test-utils/handlers';
import { freezeClock } from '@/test-utils/time';
import { TrafficHistory } from './TrafficHistory';

const meta = {
  title: 'Pages/Traffic/Components/TrafficHistory',
  component: TrafficHistory,
  parameters: { layout: 'padded', msw: { handlers: [breakdownHandlers.ok] } },
  args: { traffic: trafficFixture, by: 'session', metric: 'cost', range: 'hour' },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
  beforeEach: () => freezeClock(),
} satisfies Meta<typeof TrafficHistory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BySession: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('img', { name: /by session$/ })).toBeInTheDocument();
  },
};

export const ByClient: Story = {
  args: { by: 'client', range: 'week' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('img', { name: /by client$/ })).toBeInTheDocument();
  },
};

export const ByProvider: Story = {
  args: { by: 'provider', range: 'week', metric: 'output' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: /by provider$/ })).toBeInTheDocument();
  },
};
