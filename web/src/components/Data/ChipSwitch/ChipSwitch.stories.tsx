import { useState, type JSX } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import { ChipSwitch } from './ChipSwitch';

const options = [
  { id: 'context', name: 'Context', figure: '470K' },
  { id: 'cost', name: 'Cost', figure: '$0.33' },
  { id: 'total', name: 'Spent', figure: '$96' },
] as const;

type Choice = (typeof options)[number]['id'];

function Switch(): JSX.Element {
  const [value, setValue] = useState<Choice>('context');
  return <ChipSwitch label="Chart" options={options} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Components/Data/ChipSwitch',
  component: Switch,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: /^Cost/ }));
    await expect(canvas.getByRole('button', { name: /^Cost/ })).toHaveAttribute('aria-pressed', 'true');
  },
};
