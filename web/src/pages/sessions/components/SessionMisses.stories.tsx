import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { longSessionFixture } from '@/test-utils/handlers';
import { SessionMisses } from './SessionMisses';

const meta = {
  title: 'Pages/Sessions/Components/SessionMisses',
  component: SessionMisses,
  parameters: { layout: 'padded' },
  args: { requests: longSessionFixture.requests },
  decorators: [
    Story => (
      <div className="w-180 rounded-md border border-border bg-surface px-4 py-2">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SessionMisses>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(3);
  },
};

export const NoMisses: Story = {
  args: { requests: longSessionFixture.requests.slice(1, 40) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^No request missed the cache/)).toBeInTheDocument();
  },
};
