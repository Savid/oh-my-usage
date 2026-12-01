import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, within } from 'storybook/test';
import type { UsageSample } from '@/api';
import { historyFixture, seatFixture } from '@/test-utils/handlers';
import { at } from '@/test-utils/time';
import { UsageHistoryChart } from './UsageHistoryChart';

const HOUR = 3_600_000;

function climb(limitId: string, label: string, from: number, perStep: number): UsageSample[] {
  return Array.from({ length: 13 }, (_, step) => ({
    at: at((step - 12) * 2 * HOUR),
    limitId,
    label,
    usedFraction: Math.round((from + step * perStep) * 100) / 100,
  }));
}

/** Points at the chart's latest moment and reads the card that comes up beside the line. */
function pointAtLatest(canvasElement: HTMLElement): ReturnType<typeof within> {
  const plot = canvasElement.querySelector<SVGRectElement>('[data-testid="plot"]');
  if (!plot) throw new Error('no plot');
  const box = plot.getBoundingClientRect();
  fireEvent.pointerMove(plot, { clientX: box.right - 1, clientY: box.top + box.height / 2 });
  const card = canvasElement.ownerDocument.querySelector<HTMLElement>('section[aria-hidden="true"]');
  if (!card) throw new Error('no card');
  return within(card);
}

const meta = {
  title: 'Pages/Accounts/Components/UsageHistoryChart',
  component: UsageHistoryChart,
  parameters: { layout: 'padded' },
  args: { samples: historyFixture.samples },
  decorators: [
    Story => (
      <div className="flex max-w-page rounded-md border border-border bg-surface py-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UsageHistoryChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole('img', { name: 'Used share of each limit over time' })).toBeInTheDocument();
    // Pointing reads a moment in a card beside the line; the table repeats the values.
    await expect(pointAtLatest(canvasElement).getByText('76%')).toBeInTheDocument();
  },
};

/** On the account's page: the main window first, in its provider's colour with a glow, each line named shortly. */
export const OnItsPage: Story = {
  args: {
    provider: seatFixture.provider,
    limits: seatFixture.limits,
    heading: <h2 className="text-body font-semibold tracking-caps uppercase">Quota used</h2>,
  },
  play: async ({ canvasElement }) => {
    const card = pointAtLatest(canvasElement);
    await expect(card.getByText('7 Day')).toBeInTheDocument();
    await expect(card.getByText('7 Day Fable')).toBeInTheDocument();
  },
};

export const ThreeLimits: Story = {
  args: {
    samples: [
      ...climb('5h', 'Claude 5 Hour', 0.05, 0.03),
      ...climb('7d', 'Claude 7 Day', 0.4, 0.02),
      ...climb('7d:fable', 'Claude 7 Day (Fable)', 0.1, 0.06),
    ],
  },
  play: async ({ canvasElement }) => {
    const card = pointAtLatest(canvasElement);
    await expect(card.getByText('Claude 5 Hour')).toBeInTheDocument();
    await expect(card.getByText('Claude 7 Day (Fable)')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { samples: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No usage has been recorded in this period yet.')).toBeInTheDocument();
  },
};

export const SingleSample: Story = {
  args: { samples: [{ at: at(0), limitId: '7d', label: 'Claude 7 Day', usedFraction: 0.4 }] },
  play: async ({ canvasElement }) => {
    await expect(pointAtLatest(canvasElement).getByText('40%')).toBeInTheDocument();
  },
};

export const Overage: Story = {
  args: { samples: climb('credits', 'Monthly credits', 0.7, 0.05) },
  play: async ({ canvasElement }) => {
    // The last samples run over the limit: the line stops at the top, the readout does not.
    await expect(pointAtLatest(canvasElement).getByText('130%')).toBeInTheDocument();
  },
};

export const MoreLimitsThanColours: Story = {
  args: {
    samples: ['One', 'Two', 'Three', 'Four'].flatMap((label, index) =>
      climb(label, `Limit ${label}`, index / 10, 0.02)
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Showing the first 3 of 4 limits.')).toBeInTheDocument();
  },
};

export const HoverInteraction: Story = {
  play: async ({ canvas }) => {
    await userEvent.hover(canvas.getByTestId('plot'));
    await expect(await canvas.findByText(/^At /)).toBeInTheDocument();
    await expect(canvas.getByTestId('crosshair')).toBeInTheDocument();
  },
};

export const TableInteraction: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByText('Show as a table'));
    await expect(canvas.getByRole('table')).toBeVisible();
    await expect(canvas.getAllByRole('row')).toHaveLength(30);
  },
};
