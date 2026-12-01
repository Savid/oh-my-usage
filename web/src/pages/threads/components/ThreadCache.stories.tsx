import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { longThreadFixture } from '@/test-utils/handlers';
import { ThreadCache } from './ThreadCache';

const meta = {
  title: 'Pages/Threads/Components/ThreadCache',
  component: ThreadCache,
  parameters: { layout: 'padded' },
  args: { counts: longThreadFixture.summary.counts, anthropic: true },
  decorators: [
    Story => (
      <div className="w-150 rounded-md border border-border bg-surface p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadCache>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Writes are a few percent of the tokens and most of a third of what the context cost. */
export const Anthropic: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Cache writes are/)).toBeInTheDocument();
  },
};

export const OtherProvider: Story = {
  args: { anthropic: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/^Cache writes are/)).not.toBeInTheDocument();
  },
};
