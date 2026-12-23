import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { resetPlanSeats, seatFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { ResetSteps } from './ResetSteps';

const meta = {
  title: 'Pages/Accounts/Components/ResetSteps',
  component: ResetSteps,
  parameters: { layout: 'padded' },
  args: { account: resetPlanSeats.nextWindow, now: NOW_MS },
} satisfies Meta<typeof ResetSteps>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The week is spent and ends by itself first; the reset is spent in the next one. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4);
    await expect(canvas.getByRole('listitem', { current: 'step' })).toHaveTextContent('Week resets on its own');
  },
};

export const Filling: Story = {
  args: { account: resetPlanSeats.fillingFirst },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('At 62% now. The gateway picks it first now.')).toBeInTheDocument();
  },
};

/** With time in hand, and a reset worth keeping for the next week if this one never fills. */
export const FillingInTime: Story = {
  args: { account: resetPlanSeats.filling },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Gets priority')).toBeInTheDocument();
    await expect(canvas.getByText('Full reset kept for the next week')).toBeInTheDocument();
  },
};

export const Due: Story = {
  args: { account: resetPlanSeats.due },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Full reset about to be spent')).toBeInTheDocument();
  },
};

export const Held: Story = {
  args: { account: resetPlanSeats.held },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Cooling down for 5h.')).toBeInTheDocument();
  },
};

export const Paused: Story = {
  args: { account: resetPlanSeats.paused },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/sends it nothing until it is resumed/)).toBeInTheDocument();
  },
};

export const Blocked: Story = {
  args: { account: resetPlanSeats.blocked },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('At 55% now. Blocked for 2h; it fills after that.')).toBeInTheDocument();
  },
};

export const Spent: Story = {
  args: { account: resetPlanSeats.spent },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Full reset spent')).toBeInTheDocument();
  },
};

export const OldPlan: Story = {
  args: { account: resetPlanSeats.old },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/plan 22m old/)).toHaveClass('text-warn');
  },
};

/** The gateway plans nothing: no panel. */
export const Empty: Story = {
  args: { account: seatFixture },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region')).not.toBeInTheDocument();
  },
};
