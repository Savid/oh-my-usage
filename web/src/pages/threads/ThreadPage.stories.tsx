import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { configHandlers, threadHandlers } from '@/test-utils/handlers';
import { freezeClock } from '@/test-utils/time';
import { ThreadPage } from './ThreadPage';

const meta = {
  title: 'Pages/Threads/ThreadPage',
  component: ThreadPage,
  tags: ['!autodocs'],
  parameters: { layout: 'fullscreen', msw: { handlers: [configHandlers.ok, threadHandlers.ok] } },
  args: { source: 'amp', threadId: 'T-01a22ffc-571c-7628-8229-fd8109e1a25f' },
  decorators: [
    Story => (
      <div className="p-2 sm:p-3">
        <Story />
      </div>
    ),
  ],
  // The fixtures are built against NOW_MS, so the page reads its clock there.
  beforeEach: () => freezeClock(),
} satisfies Meta<typeof ThreadPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An Amp thread that started over twice, each restart writing its history to the cache again. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('$96.40')).toBeInTheDocument();
    const requests = canvas.getByRole('region', { name: 'Requests' });
    await expect(within(requests).getAllByText('started over')).toHaveLength(2);
  },
};

export const Missing: Story = {
  parameters: { msw: { handlers: [configHandlers.ok, threadHandlers.missing] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^No request of this thread is stored/)).toBeInTheDocument();
  },
};

export const Loading: Story = {
  parameters: { msw: { handlers: [configHandlers.ok, threadHandlers.pending] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading the thread…');
  },
};

export const Down: Story = {
  parameters: { msw: { handlers: [configHandlers.ok, threadHandlers.down] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Could not load the thread')).toBeInTheDocument();
  },
};
