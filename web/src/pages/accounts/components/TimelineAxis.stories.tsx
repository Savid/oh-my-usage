import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { NOW_MS } from '@/test-utils/time';
import { TimelineAxis } from './TimelineAxis';

const DAY = 24 * 3_600_000;

const meta = {
  title: 'Pages/Accounts/Components/TimelineAxis',
  component: TimelineAxis,
  parameters: { layout: 'padded' },
  // As the page draws it: a week behind, half a week ahead, now two thirds across.
  args: { span: { start: NOW_MS - 7 * DAY, end: NOW_MS + 3.5 * DAY }, now: NOW_MS },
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

/**
 * Every word on the axis is whole, inside it, and clear of every other word:
 * measured in the browser.
 */
async function expectLaidOut(canvasElement: HTMLElement): Promise<void> {
  const axis = canvasElement.querySelector<SVGSVGElement>('svg[role="img"]')!;
  const view = axis.viewBox.baseVal;
  const boxes = [...axis.querySelectorAll<SVGTextElement>('text')].map(text => ({
    text: text.textContent ?? '',
    box: text.getBBox(),
  }));
  for (const { text, box } of boxes) {
    await expect(box.x >= 0 && box.x + box.width <= view.width, `"${text}" clipped`).toBe(true);
  }
  for (const [index, one] of boxes.entries()) {
    for (const other of boxes.slice(index + 1)) {
      const meet =
        one.box.x < other.box.x + other.box.width &&
        other.box.x < one.box.x + one.box.width &&
        one.box.y < other.box.y + other.box.height &&
        other.box.y < one.box.y + one.box.height;
      await expect(meet, `"${one.text}" on "${other.text}"`).toBe(false);
    }
  }
}

export const Default: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expectLaidOut(canvasElement);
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
    await expectLaidOut(canvasElement);
  },
};

/** Narrow, the pointer just past now: the pills, captions and days still keep apart. */
export const NarrowCursorNearNow: Story = {
  args: { cursor: NOW_MS + 6 * 3_600_000 },
  decorators: [
    Story => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expectLaidOut(canvasElement);
  },
};
