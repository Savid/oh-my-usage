import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { sessionFixture } from '@/test-utils/handlers';
import { SessionRequests } from './SessionRequests';

const meta = {
  title: 'Pages/Sessions/Components/SessionRequests',
  component: SessionRequests,
  parameters: { layout: 'padded' },
  args: { requests: sessionFixture.requests },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SessionRequests>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A session that started over once: that request's cache write is the whole history again. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText('started over')).toHaveLength(2);
  },
};

export const Empty: Story = {
  args: { requests: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No request of this session is stored.')).toBeInTheDocument();
  },
};
