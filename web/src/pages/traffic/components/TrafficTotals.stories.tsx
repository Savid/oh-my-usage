import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { trafficFixture } from '@/test-utils/handlers';
import { TrafficTotals } from './TrafficTotals';

const meta = {
  title: 'Pages/Traffic/Components/TrafficTotals',
  component: TrafficTotals,
  parameters: { layout: 'padded' },
  args: { windows: trafficFixture.windows },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TrafficTotals>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('term')).toHaveLength(3);
  },
};
