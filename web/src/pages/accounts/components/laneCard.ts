import { formatPercent, formatShort } from '@/lib/format';

/** A character of the small type: Geist Mono advances every glyph 0.6em, at 11px. */
export const MONO_CHAR = 6.6;
/** The reset mark's size, and the room either side of it. */
export const MARK = 9;
export const MARK_GAP = 4;

const PAD = 6;
const ROW = 14;
/** The header's own height: a row and the rule under it. */
const HEAD = ROW + 4;
const GAP = 8;
const BAR = 40;
const CARD_MIN = 196;

/** One window on a pinned card. */
export interface CardRow {
  /** Its short name: 7d, 5h, Fable. */
  tag: string;
  /** Its share at the moment; nothing when nothing is known of it then. */
  value: number | undefined;
  /** The forecast's band around it, for the main window ahead of now. */
  low?: number;
  high?: number;
  /** How long from the moment until it resets, in milliseconds, when that is known. */
  resetIn?: number;
  /** Whether it is the lane's main window, the one drawn large. */
  main: boolean;
}

/** What a pinned card says: what kind of reading it is, what that rests on, and each window. */
export interface CardModel {
  kind: 'recorded' | 'forecast' | 'out';
  /** What a forecast rests on: "based on 4 wk". */
  note?: string;
  rows: readonly CardRow[];
}

/** Where a card's columns fall, from its left edge, and how big it is. */
export interface CardLayout {
  width: number;
  height: number;
  /** The right edge of the figures, which line up on it. */
  valueRight: number;
  /** Where the bars start; nothing when the lane is too narrow for them. */
  barLeft?: number;
  barWidth: number;
  /** Where the resets start. */
  resetLeft: number;
  /** The rows' middles, from the card's top. */
  rowMiddles: number[];
  /** The header's middle and its rule, from the card's top. */
  headMiddle: number;
  rule: number;
  pad: number;
}

/** A window's share as a card reads it. */
export function cardValue(row: CardRow): string {
  return row.value === undefined ? '—' : formatPercent(row.value);
}

/** How long until a reset, as a card reads it. */
export function cardReset(row: CardRow): string | undefined {
  return row.resetIn === undefined ? undefined : formatShort(row.resetIn);
}

/** The card's header in words: FORECAST · based on 4 wk. */
export function cardHead(model: CardModel): { word: string; note?: string } {
  return { word: model.kind.toUpperCase(), note: model.note };
}

/**
 * A card's columns: names, figures lined up on their right, a bar each, and
 * when each resets. The bars go first when the lane is too narrow for them.
 */
export function cardLayout(model: CardModel, room: number): CardLayout {
  const text = (value: string): number => value.length * MONO_CHAR;
  // At least as wide as the longest name most cards have (Fable), so the columns line up down the lanes.
  const tags = Math.max(text('Fable'), ...model.rows.map(row => text(row.tag)));
  const values = Math.max(text('100%'), ...model.rows.map(row => text(cardValue(row))));
  const resets = Math.max(
    0,
    ...model.rows.map(row => {
      const reset = cardReset(row);
      return reset === undefined ? 0 : MARK + MARK_GAP + text(reset);
    })
  );
  const head = cardHead(model);
  const headWidth = text(head.note ? `${head.word} · ${head.note}` : head.word);

  const valueRight = PAD + tags + GAP + values;
  const columns = (bars: boolean): number =>
    valueRight + (bars ? GAP + BAR : 0) + (resets > 0 ? GAP + resets : 0) + PAD;
  const bars = columns(true) <= room;
  // The header keeps a little more room at its end: semibold capitals run wide in some fallbacks.
  // Every card is at least as wide as most are, so the cards down the lanes line up.
  const width = Math.max(CARD_MIN, columns(bars), PAD + headWidth + PAD + 2);

  return {
    width,
    height: PAD + HEAD + model.rows.length * ROW + PAD - 2,
    valueRight,
    barLeft: bars ? valueRight + GAP : undefined,
    barWidth: BAR,
    resetLeft: valueRight + (bars ? GAP + BAR : 0) + GAP,
    rowMiddles: model.rows.map((_, index) => PAD + HEAD + index * ROW + ROW / 2),
    headMiddle: PAD + ROW / 2 - 1,
    rule: PAD + ROW + 1,
    pad: PAD,
  };
}
