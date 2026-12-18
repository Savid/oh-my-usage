import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { wrappedHandlers } from '@/test-utils/handlers';
import { freezeClock } from '@/test-utils/time';
import { WrappedPage } from './WrappedPage';
const meta = {
  title: 'Pages/Wrapped/WrappedPage',
  component: WrappedPage,
  tags: ['!autodocs'],
  parameters: { layout: 'fullscreen', msw: { handlers: [wrappedHandlers.ok] } },
  beforeEach: () => freezeClock(),
} satisfies Meta<typeof WrappedPage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('omp crew presents')).toBeInTheDocument();
  },
};
export const Loading: Story = {
  parameters: { msw: { handlers: [wrappedHandlers.pending] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent('Wrapping up');
  },
};
export const Empty: Story = {
  parameters: { msw: { handlers: [wrappedHandlers.empty] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No recorded gateway/)).toBeInTheDocument();
  },
};
export const Error: Story = {
  parameters: { msw: { handlers: [wrappedHandlers.down] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load Wrapped');
  },
};
export const StepInteraction: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Next card' }));
    await expect(canvas.getByText('Time & devotion')).toBeInTheDocument();
  },
};
