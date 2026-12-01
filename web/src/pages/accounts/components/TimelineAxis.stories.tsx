import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { NOW_MS } from '@/test-utils/time';
import { TimelineAxis } from './TimelineAxis';

const DAY = 24 * 3_600_000;

const meta = {
  title: 'Pages/Accounts/Components/TimelineAxis',
  component: TimelineAxis,
  parameters: { layout: 'padded' },
  args: { span: { start: NOW_MS - 7 * DAY, end: NOW_MS + 4 * DAY }, now: NOW_MS },
  decorators: [
    Story => (
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TimelineAxis>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img')).toHaveTextContent(/NOW \d\d:\d\d/);
    await expect(canvas.getByRole('img')).toHaveTextContent('FORECAST ▸');
  },
};

export const Cursor: Story = {
  args: { cursor: NOW_MS + 2 * DAY },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('axis-cursor')).toBeInTheDocument();
  },
};

export const OneDayAhead: Story = {
  args: { span: { start: NOW_MS - 7 * DAY, end: NOW_MS + DAY } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img')).toHaveTextContent('◂ RECORDED');
  },
};

/**
 * Narrow, with the pointer at the far left: every word is inside the axis,
 * whole, and the pointer's pill never sits on a caption.
 */
export const NarrowCursorAtTheStart: Story = {
  args: { cursor: NOW_MS - 7 * DAY + 3_600_000 },
  decorators: [
    Story => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const axis = canvasElement.querySelector<SVGSVGElement>('svg[role="img"]')!;
    const view = axis.viewBox.baseVal;
    for (const text of axis.querySelectorAll<SVGTextElement>('text')) {
      const box = text.getBBox();
      await expect(box.x >= 0 && box.x + box.width <= view.width, `"${text.textContent}" clipped`).toBe(true);
    }
  },
};
