import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { breakdownSeries, chartGroup } from '@/lib/breakdown';
import { buildBreakdown } from '@/test-utils/handlers';
import { TrafficLegend } from './TrafficLegend';

const data = buildBreakdown('session', 'hour');
const { groups } = breakdownSeries(data, 'session');

const meta = {
  title: 'Pages/Traffic/Components/TrafficLegend',
  component: TrafficLegend,
  parameters: { layout: 'padded' },
  args: {
    rows: data.rows.map((row, index) => ({
      group: index < 4 ? groups[index]! : { ...chartGroup(row.key, 'session', 0), key: `row-${index}` },
      counts: row.counts,
      drawn: index < 4,
    })),
    noun: 'Session',
    onIsolate: () => {},
  },
  decorators: [
    Story => (
      <div className="rounded-md border border-border bg-surface p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TrafficLegend>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('button')).toHaveLength(4);
  },
};

/** One session picked: the rest fade, and the header says how to show them all. */
export const Isolated: Story = {
  args: { isolated: groups[0]!.key },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Drawing one alone: pick it again to draw them all.')).toBeInTheDocument();
  },
};
