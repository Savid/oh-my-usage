import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { longThreadFixture, threadsFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { ThreadOverview } from './ThreadOverview';

const meta = {
  title: 'Pages/Threads/Components/ThreadOverview',
  component: ThreadOverview,
  parameters: { layout: 'padded' },
  args: { summary: longThreadFixture.summary, now: NOW_MS },
  decorators: [
    Story => (
      <div className="w-120 rounded-md border border-border bg-surface p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: /Open in Amp/ })).toBeInTheDocument();
  },
};

/** A Claude Code session that never started over: no link out, no warning. */
export const Steady: Story = {
  args: { summary: threadsFixture.threads[1]! },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('link')).not.toBeInTheDocument();
  },
};
