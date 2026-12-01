import { describe, expect, it } from 'vitest';
import { cardLayout, type CardModel } from './laneCard';

const claude: CardModel = {
  kind: 'forecast',
  note: 'based on 4 wk',
  rows: [
    { tag: '7d', value: 0.84, low: 0.83, high: 0.85, resetIn: 3 * 86_400_000, main: true },
    { tag: '5h', value: undefined, main: false },
    { tag: 'Fable', value: 0.71, resetIn: 3 * 86_400_000, main: false },
  ],
};
const grok: CardModel = {
  kind: 'recorded',
  rows: [
    { tag: '30d', value: 0.21, main: true },
    { tag: '7d', value: 0.39, main: false },
  ],
};

describe('cardLayout', () => {
  it('lines the columns up from card to card, whatever the windows are called', () => {
    const one = cardLayout(claude, 1000);
    const other = cardLayout(grok, 1000);
    expect(other.valueRight).toBe(one.valueRight);
    expect(other.barLeft).toBe(one.barLeft);
    expect(other.width).toBeGreaterThanOrEqual(196);
    expect(one.rowMiddles).toHaveLength(3);
    expect(one.height).toBeGreaterThan(other.height);
  });

  it('leaves the bars out on a lane too narrow for them', () => {
    const narrow = cardLayout(claude, 150);
    expect(narrow.barLeft).toBeUndefined();
    expect(narrow.resetLeft).toBeLessThan(cardLayout(claude, 1000).resetLeft);
  });
});
