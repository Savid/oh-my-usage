import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { longThreadFixture } from '@/test-utils/handlers';
import { ThreadChart } from './ThreadChart';

const meta = {
  title: 'Pages/Threads/Components/ThreadChart',
  component: ThreadChart,
  parameters: { layout: 'padded' },
  args: { requests: longThreadFixture.requests, label: 'Context of each request' },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadChart>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two hours of an Amp thread: the context grows, two restarts and a miss stand out in the warning colour. */
export const Context: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByTestId('restart')).toHaveLength(2);
  },
};

export const Cost: Story = {
  args: { metric: 'cost', label: 'Cost of each request' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('this request')).toBeInTheDocument();
  },
};

/** The cost so far: each miss is a dot where the line steps up. */
export const Spent: Story = {
  args: { metric: 'spent', label: 'Cost so far' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('so far')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { requests: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No request of this thread is stored.')).toBeInTheDocument();
  },
};
