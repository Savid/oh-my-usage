import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';
import { chartGroup } from '@/lib/breakdown';
import { formatCount, formatPercent } from '@/lib/format';
import { MomentList } from './MomentList';
import type { MomentEntry } from './MomentList.types';

const session = (
  sessionId: string,
  source: string,
  index: number,
  value: number | undefined,
  drawn = true
): MomentEntry => ({
  group: { ...chartGroup({ source, sessionId }, 'session', index), key: sessionId },
  drawn,
  value,
});

const entries: MomentEntry[] = [
  session('T-01a2184c-39a9-7628-8229-fd8109e1a25f', 'amp', 0, 107),
  session('T-01a23196-0794-766e-9dad-8d2f52c11d1c', 'amp', 1, 67),
  session('8f4c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b', 'claude-code', 2, 41),
  session('0199a1b2-7c3d-7e4f-9a8b-1c2d3e4f5a6b', 'codex', 3, 25),
  ...Array.from({ length: 9 }, (_, index) =>
    session(`T-01a2${index}d8b-4fd5-772a-b94a-52a7814b5b2f`, 'amp', 0, 180 - index * 19, false)
  ),
  { group: chartGroup({}, 'session', 0), drawn: false, value: 3 },
];

const meta = {
  title: 'Components/Data/MomentList',
  component: MomentList,
  args: {
    title: '14:02:31 · 3m before',
    entries,
    noun: ['session', 'sessions'],
    format: value => formatCount(Math.round(value)),
    suffix: '/s',
    adds: true,
    onRelease: fn(),
  },
  decorators: [
    Story => (
      <div className="flex size-80 flex-col">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MomentList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Fourteen sessions at the moment, highest first: the four the chart colours in their colour, the rest in grey. */
export const Default: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByText(/^14 sessions/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Release' }));
    await expect(args.onRelease).toHaveBeenCalled();
  },
};

/** A share is listed group by group, and not added up. */
export const Share: Story = {
  args: {
    format: formatPercent,
    suffix: '',
    adds: false,
    entries: entries.map((entry, index) => ({ ...entry, value: index === 2 ? undefined : 1 - index / 40 })),
  },
};

export const Loading: Story = { args: { entries: undefined } };

export const Failed: Story = { args: { entries: undefined, failed: true } };

export const Empty: Story = { args: { entries: [] } };
