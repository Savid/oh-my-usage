import { useEffect, type JSX, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useQueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, within } from 'storybook/test';
import { configHandlers, threadFixture, threadHandlers } from '@/test-utils/handlers';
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
          answered++ === 0 ? HttpResponse.json(threadFixture) : new HttpResponse(null, { status: 502 })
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
    await expect(await canvas.findByText('$96.40')).toBeInTheDocument();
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
