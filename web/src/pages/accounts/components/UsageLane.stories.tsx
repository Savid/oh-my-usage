import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import type { Account, UsageTrend } from '@/api';
import {
  buildForecast,
  forecastsFixture,
  keyFixture,
  pausedSeatFixture,
  seatFixture,
  strayFixture,
  trafficFixture,
  trendsFixture,
} from '@/test-utils/handlers';
import { at, NOW_MS } from '@/test-utils/time';
import { UsageLane } from './UsageLane';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A Codex week filling at two points an hour: at that pace it runs out a day before it resets. */
const climbing: Account = {
  ...strayFixture,
  limits: [
    { id: 'codex:7d', label: '7 days', usedFraction: 0.5, resetsAt: at(50 * HOUR), windowSeconds: 7 * 86_400 },
    {
      id: 'codex:5h',
      label: '5 hours',
      usedFraction: 0.64,
      resetsAt: at(2 * HOUR),
      windowSeconds: 5 * 3600,
    },
  ],
};

const climbingTrends: UsageTrend[] = [
  {
    accountId: strayFixture.id,
    limitId: 'codex:7d',
    // Nothing until yesterday, then two points an hour up to two hours ago.
    points: Array.from({ length: 24 }, (_, step) => ({
      at: at((step - 24) * 2 * HOUR),
      usedFraction: Math.round(Math.max(0, 0.5 - (24 - step) * 2 * 0.02) * 100) / 100,
    })),
  },
  {
    accountId: strayFixture.id,
    limitId: 'codex:5h',
    points: Array.from({ length: 60 }, (_, step) => ({
      at: at((step - 60) * 2 * HOUR),
      usedFraction: ((step * 37) % 100) / 100,
    })),
  },
];

/** The server's forecast for the Codex week: two points an hour, out in a day and an hour. */
const climbingForecast = buildForecast({
  accountId: strayFixture.id,
  limitId: 'codex:7d',
  used: 0.5,
  perHour: 0.02,
  resetsIn: 50 * HOUR,
});

/** The paused seat's week, held level. */
const pausedForecast = buildForecast({
  accountId: pausedSeatFixture.id,
  limitId: 'anthropic:7d',
  used: 0.19,
  perHour: 0,
  resetsIn: 33 * HOUR,
});

const meta = {
  title: 'Pages/Accounts/Components/UsageLane',
  component: UsageLane,
  parameters: { layout: 'padded' },
  args: {
    account: seatFixture,
    trends: trendsFixture.trends,
    // As the page draws it: a week behind, half a week ahead, now two thirds across.
    span: { start: NOW_MS - 7 * DAY, end: NOW_MS + 3.5 * DAY },
    now: NOW_MS,
    paused: false,
    forecast: forecastsFixture.forecasts[0],
    onCursor: fn(),
  },
  decorators: [
    Story => (
      <div className="flex h-24 overflow-hidden rounded-md border border-border bg-surface">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UsageLane>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The server's forecast after now: its p50 dashed, its p10 to p90 band faint about it. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('reset')).toHaveTextContent('↻ 21h');
    await expect(canvas.getByTestId('forecast')).toBeInTheDocument();
    await expect(canvas.getByTestId('band')).toBeInTheDocument();
  },
};

/** No forecast from the server: none is drawn, and none is made up. */
export const NoForecast: Story = {
  args: { forecast: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByTestId('forecast')).not.toBeInTheDocument();
  },
};

export const RunsOut: Story = {
  args: { account: climbing, trends: climbingTrends, forecast: climbingForecast },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('runout')).toHaveTextContent('■ out 1d 1h');
    await expect(canvas.getByTestId('dead')).toBeInTheDocument();
  },
};

/** Only a busy p90 would run it dry: an amber dotted line, said in words. */
export const MayRunOut: Story = {
  args: {
    account: climbing,
    trends: climbingTrends,
    forecast: {
      ...buildForecast({
        accountId: strayFixture.id,
        limitId: 'codex:7d',
        used: 0.5,
        perHour: 0.008,
        resetsIn: 50 * HOUR,
      }),
      mayRunOutAt: at(40 * HOUR),
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('runout')).toHaveTextContent('▲ may run out 1d 16h');
  },
};

export const Paused: Story = {
  args: { account: pausedSeatFixture, paused: true, forecast: pausedForecast },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('held')).toHaveTextContent('paused · holds');
  },
};

export const Blocked: Story = {
  args: { account: { ...pausedSeatFixture, paused: false }, forecast: pausedForecast },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('held')).toHaveTextContent('blocked 2h · holds');
  },
};

export const ResetBeyond: Story = {
  args: {
    account: {
      ...strayFixture,
      limits: [{ id: 'codex:30d', label: '30 days', usedFraction: 0.3, resetsAt: at(18 * DAY) }],
    },
    trends: [],
    forecast: undefined,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('reset')).toHaveTextContent('↻ in 18d →');
  },
};

export const NothingRecorded: Story = {
  args: { trends: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent('Nothing recorded yet');
  },
};

export const NoUsage: Story = {
  args: { account: keyFixture },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent('No usage window reported');
  },
};

export const Traffic: Story = {
  args: { account: { ...keyFixture, provider: 'opencode-go' }, traffic: trafficFixture.hours },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('lane')).toHaveTextContent(/requests an hour/i);
  },
};

export const Cursor: Story = {
  args: { cursor: NOW_MS - 2 * DAY },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('cursor')).toHaveTextContent('%');
  },
};

export const CursorOnForecast: Story = {
  args: { account: climbing, trends: climbingTrends, forecast: climbingForecast, cursor: NOW_MS + 12 * HOUR },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByTestId('readout')).toHaveTextContent(/^74% forecast/);
    await expectClearReadout(canvasElement);
  },
};

/**
 * The readout and the lane's own words never land on each other or run out
 * of the lane: measured in the browser, every word still shown is clear of
 * the readout, the readout is inside the lane and off the point it reads.
 */
async function expectClearReadout(canvasElement: HTMLElement): Promise<void> {
  const lane = canvasElement.querySelector<SVGSVGElement>('[data-testid="lane"]')!;
  const view = lane.viewBox.baseVal;
  const card = lane.querySelector<SVGRectElement>('[data-testid="readout"] rect')!.getBBox();
  const inside = card.x >= 0 && card.y >= 0 && card.x + card.width <= view.width && card.y + card.height <= view.height;
  await expect(inside).toBe(true);

  const hits = (box: DOMRect): boolean =>
    box.x < card.x + card.width &&
    card.x < box.x + box.width &&
    box.y < card.y + card.height &&
    card.y < box.y + box.height;

  for (const text of lane.querySelectorAll<SVGTextElement>('text')) {
    if (text.closest('[data-testid="readout"]') || text.getAttribute('opacity') === '0') continue;
    await expect(hits(text.getBBox()), `"${text.textContent}" under the readout`).toBe(false);
  }

  const dot = lane.querySelector<SVGCircleElement>('[data-testid="cursor"] circle');
  if (dot) await expect(hits(dot.getBBox()), 'the point read under the readout').toBe(false);
}

/** Over a run-out and its reset: the readout keeps clear of both markers' words. */
export const CursorOnRunOut: Story = {
  args: { account: climbing, trends: climbingTrends, forecast: climbingForecast, cursor: NOW_MS + 25 * HOUR },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByTestId('readout')).toHaveTextContent(/^100% out/);
    await expectClearReadout(canvasElement);
  },
};

/** Just past now on a paused seat: the readout and the held words do not pile up. */
export const CursorOnPaused: Story = {
  args: { account: pausedSeatFixture, paused: true, forecast: pausedForecast, cursor: NOW_MS + HOUR },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByTestId('readout')).toHaveTextContent(/forecast/);
    await expectClearReadout(canvasElement);
  },
};

/** A week that resets past the lane's end, climbing slowly: a forecast all the way across. */
const slowWeek: Account = {
  ...climbing,
  limits: [{ id: 'codex:7d', label: '7 days', usedFraction: 0.5, resetsAt: at(100 * HOUR), windowSeconds: 7 * 86_400 }],
};
const slowForecast = buildForecast({
  accountId: strayFixture.id,
  limitId: 'codex:7d',
  used: 0.5,
  perHour: 0.004,
  resetsIn: 100 * HOUR,
});

/** At the lane's end, on a narrow lane, pinned: the readout flips left and stays inside. */
export const CursorAtTheEnd: Story = {
  args: {
    account: slowWeek,
    trends: climbingTrends,
    forecast: slowForecast,
    cursor: NOW_MS + 3.5 * DAY - HOUR,
    pinned: true,
  },
  decorators: [
    Story => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expectClearReadout(canvasElement);
  },
};

/**
 * A short forecast side: the run-out and the reset fall past the edge, so
 * each is pointed at from it, on its own line, nothing cut.
 */
export const BeyondTheEdge: Story = {
  args: {
    account: climbing,
    trends: climbingTrends,
    forecast: climbingForecast,
    span: { start: NOW_MS - 2 * DAY, end: NOW_MS + DAY },
    cursor: NOW_MS + DAY - HOUR,
  },
  decorators: [
    Story => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByTestId('runout')).toHaveTextContent('■ out 1d 1h →');
    const lane = canvasElement.querySelector<SVGSVGElement>('[data-testid="lane"]')!;
    const view = lane.viewBox.baseVal;
    for (const text of lane.querySelectorAll<SVGTextElement>('text')) {
      if (text.getAttribute('opacity') === '0') continue;
      const box = text.getBBox();
      await expect(box.x >= 0 && box.x + box.width <= view.width, `"${text.textContent}" cut`).toBe(true);
    }
    await expectClearReadout(canvasElement);
  },
};

export const PointingInteraction: Story = {
  play: async ({ args, canvas }) => {
    const target = canvas.getByTestId('lane').querySelector('rect[pointer-events="all"]')!;
    await userEvent.hover(target);
    await waitFor(() => expect(args.onCursor).toHaveBeenCalledWith(expect.any(Number)));
    await userEvent.unhover(target);
    await waitFor(() => expect(args.onCursor).toHaveBeenLastCalledWith(undefined));
  },
};
