import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { staleSessionsFixture, sessionsFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { TrafficSessions } from './TrafficSessions';

const meta = {
  title: 'Pages/Traffic/Components/TrafficSessions',
  component: TrafficSessions,
  parameters: { layout: 'padded' },
  args: { list: sessionsFixture, pending: false, failed: false, now: NOW_MS },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TrafficSessions>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('table')).toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'T-01a22ffc-571c…' })).toBeInTheDocument();
  },
};

/** The gateway stopped answering: the last list, how old it is and why. */
export const Stale: Story = {
  args: { list: staleSessionsFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent(/Read 12 min ago/);
  },
};

/** A stock gateway keeps no request log. */
export const Unavailable: Story = {
  args: { list: { available: false, missedRequests: 0, sessions: [] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/this gateway keeps none/)).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { list: { ...sessionsFixture, sessions: [] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No client named a session in the last 7 days.')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { list: undefined, pending: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading the sessions…');
  },
};

export const Failed: Story = {
  args: { list: undefined, failed: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load the sessions.');
  },
};
