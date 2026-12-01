import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { chartGroup } from '@/lib/breakdown';
import { GroupMark } from './GroupMark';

const meta = {
  title: 'Components/Data/GroupMark',
  component: GroupMark,
  parameters: { layout: 'padded' },
  args: { group: chartGroup({ source: 'amp', sessionId: 'T-1' }, 'session', 0) },
  decorators: [
    Story => (
      <div className="flex items-center gap-2 text-caption">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GroupMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Session: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg')).toHaveClass('text-series-1');
  },
};

export const Other: Story = {
  args: { group: chartGroup({}, 'session', 4, true) },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('circle')).toHaveAttribute('fill', 'none');
  },
};
