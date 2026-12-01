import { useEffect, type JSX, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useQueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, within } from 'storybook/test';
import { configHandlers, longThreadFixture, threadHandlers } from '@/test-utils/handlers';
import { freezeClock } from '@/test-utils/time';
import { ThreadPage } from './ThreadPage';

const meta = {
  title: 'Pages/Threads/ThreadPage',
  component: ThreadPage,
  tags: ['!autodocs'],
  parameters: { layout: 'fullscreen', msw: { handlers: [configHandlers.ok, threadHandlers.long] } },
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

/** Two hours of an Amp thread: its context grows to 518K, it starts over twice and misses the cache once. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByText('$30.36')).toHaveLength(2);
    const misses = canvas.getByRole('region', { name: 'Biggest misses' });
    await expect(within(misses).getAllByRole('listitem')).toHaveLength(3);
  },
};

/** Asks again once the first answer is in, as the page's refetch would a little later. */
function RefetchSoon({ children }: { children: ReactNode }): JSX.Element {
  const client = useQueryClient();
  useEffect(() => {
    const timer = setTimeout(() => void client.refetchQueries(), 300);
    return () => clearTimeout(timer);
  }, [client]);
  return <>{children}</>;
}

let answered = 0;

/** oh-my-usage stopped answering: the last of the thread, and a notice that it is not current. */
export const Stale: Story = {
  parameters: {
    msw: {
      handlers: [
        configHandlers.ok,
        http.get('/api/v1/threads/:source/:threadId', () =>
          answered++ === 0 ? HttpResponse.json(longThreadFixture) : new HttpResponse(null, { status: 502 })
        ),
      ],
    },
  },
  decorators: [
    Story => (
      <RefetchSoon>
        <Story />
      </RefetchSoon>
    ),
  ],
  beforeEach: () => {
    answered = 0;
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByText('$30.36')).toHaveLength(2);
    await expect(await canvas.findByText('Lost contact with oh-my-usage', {}, { timeout: 3000 })).toBeInTheDocument();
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
