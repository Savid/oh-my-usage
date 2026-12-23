import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { lapsingSeatFixture, resetPlanSeats, seatFixture, strayFixture } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { SavedResets } from './SavedResets';

const meta = {
  title: 'Pages/Accounts/Components/SavedResets',
  component: SavedResets,
  parameters: { layout: 'padded' },
  args: { resets: seatFixture.resets, limits: seatFixture.limits, now: NOW_MS },
  decorators: [
    Story => (
      <div className="max-w-narrow">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SavedResets>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('region', { name: 'Saved resets' })).toHaveTextContent('Saved resets21 usable now');
    await expect(canvas.getByText('usable now')).toBeInTheDocument();
    await expect(canvas.getByText('Fable week')).toBeInTheDocument();
  },
};

export const Lapsing: Story = {
  args: { resets: lapsingSeatFixture.resets, limits: lapsingSeatFixture.limits },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/before 7 Day resets: spend it or lose it/)).toHaveClass('text-warn');
  },
};

/** Two, one of which the gateway is on its way to spend by itself. */
export const Planned: Story = {
  args: { resets: resetPlanSeats.several.resets, limits: resetPlanSeats.several.limits, onTrack: true },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText(/the gateway plans to spend it/)).toHaveLength(1);
    await expect(canvas.queryByText(/spend it or lose it/)).not.toBeInTheDocument();
  },
};

export const Undescribed: Story = {
  args: { resets: strayFixture.resets, limits: strayFixture.limits },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('A limit reset')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { resets: undefined, limits: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('This account holds no saved resets.')).toBeInTheDocument();
  },
};
