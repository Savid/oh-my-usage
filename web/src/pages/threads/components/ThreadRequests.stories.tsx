import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { threadFixture } from '@/test-utils/handlers';
import { ThreadRequests } from './ThreadRequests';

const meta = {
  title: 'Pages/Threads/Components/ThreadRequests',
  component: ThreadRequests,
  parameters: { layout: 'padded' },
  args: { requests: threadFixture.requests, fromStart: true },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ThreadRequests>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A thread that started over once: that request's cache write is the whole history again. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('started over')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { requests: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No request of this thread is stored.')).toBeInTheDocument();
  },
};
