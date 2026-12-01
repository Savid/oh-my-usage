import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test-utils';
import { ChipSwitch } from './ChipSwitch';

const options = [
  { id: 'recent', name: 'Recent' },
  { id: 'cost', name: 'Cost', figure: '$96' },
] as const;

describe('ChipSwitch', () => {
  it('lights the choice made and says which it is', () => {
    render(<ChipSwitch label="Sort sessions by" options={options} value="cost" onChange={() => {}} />);

    expect(screen.getByRole('group', { name: 'Sort sessions by' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recent' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Cost $96' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('calls back with the choice picked', () => {
    const onChange = vi.fn();
    render(<ChipSwitch label="Sort sessions by" options={options} value="cost" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Recent' }));
    expect(onChange).toHaveBeenCalledWith('recent');
  });
});
