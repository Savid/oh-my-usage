import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import type { AccountPriority } from '@/api';
import { at, NOW_MS } from '@/test-utils/time';
import { PriorityPill } from './PriorityPill';

const first: AccountPriority = {
  position: 0,
  rank: 1,
  standing: 'ranked',
  reason: 'lapsing',
  lapsingAt: at(24 * 3_600_000),
  usageRanked: true,
  blocked: false,
  inReserve: false,
  hot: false,
  accountPriority: 0,
  weekUsed: 0.3,
};

const meta = {
  title: 'Pages/Accounts/Components/PriorityPill',
  component: PriorityPill,
  parameters: { layout: 'padded' },
  args: { priority: first, now: NOW_MS, reason: 'always' },
  argTypes: { reason: { control: 'inline-radio', options: ['always', 'wide', 'never'] } },
} satisfies Meta<typeof PriorityPill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('priority')).toHaveTextContent('1st · reset lapses in 1d');
  },
};

export const HeldBack: Story = {
  args: {
    priority: {
      ...first,
      position: 3,
      rank: undefined,
      standing: 'later',
      reason: 'hot',
      hot: true,
      behindBecause: 'hot',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('priority')).toHaveAttribute('data-standing', 'later');
    await expect(canvas.getByTestId('priority')).toHaveTextContent('later · 5h nearly full');
  },
};

export const Last: Story = {
  args: {
    priority: {
      ...first,
      position: 5,
      rank: undefined,
      standing: 'last',
      reason: 'allowance-spent',
      behindBecause: 'allowance-spent',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('priority')).toHaveTextContent('last · allowance spent');
  },
};
