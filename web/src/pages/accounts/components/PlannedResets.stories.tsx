import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { resetPlanSeats, seatFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { PlannedResets } from './PlannedResets';

const { old, ...current } = resetPlanSeats;

const meta = {
  title: 'Pages/Accounts/Components/PlannedResets',
  component: PlannedResets,
  parameters: { layout: 'padded' },
  args: { accounts: Object.values(current), now: NOW_MS },
} satisfies Meta<typeof PlannedResets>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    // Every state but the one already spent.
    await expect(canvas.getAllByRole('listitem')).toHaveLength(8);
  },
};

export const OldPlan: Story = {
  args: { accounts: [old] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/plan 22m old/)).toHaveClass('text-warn');
  },
};

/** The gateway plans nothing: no panel. */
export const Empty: Story = {
  args: { accounts: [seatFixture] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('region')).not.toBeInTheDocument();
  },
};
