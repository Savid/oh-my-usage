// Adapted from oh-my-pi v19.8.0, MIT. See /omp-wrapped-LICENSE.txt.
/** Milliseconds a card change animates. */
export const WRAPPED_TRANSITION_MS = 650;
/** Milliseconds a deck notice (a starred card, a saved GIF) stays up. */
export const WRAPPED_NOTICE_MS = 6000;

/** A card's colour family: the five categories, plus the cracktro intro and the summary outro. */
export type WrappedCategory = 'intro' | 'time' | 'voice' | 'models' | 'agent' | 'projects' | 'outro';
/** A labelled share of a whole (`value` 0–1) and its printed amount. */
interface WrappedMeter {
  readonly label: string;
  readonly value: number;
  readonly text: string;
}

/** The small picture under a card's copy. */
export type WrappedVisual =
  /** The intro's starfield and its scrolling text. */
  | { readonly kind: 'stars'; readonly scroller: string }
  /** A ring filled to `value` (0–1) around `label`, `caption` under it. */
  | { readonly kind: 'ring'; readonly value: number; readonly label: string; readonly caption: string }
  /** Columns of `values` (scaled to their max), `hot` indexes highlighted; `second` a paired series. */
  | {
      readonly kind: 'bars';
      readonly values: readonly number[];
      readonly labels: readonly string[];
      readonly hot: readonly number[];
      readonly peak?: string;
      readonly second?: readonly number[];
      readonly legend?: readonly [string, string];
    }
  /** A shelf of `count` book spines. */
  | { readonly kind: 'books'; readonly count: number; readonly caption?: string }
  /** Squares filled column by column, `rows` tall: 2 on, 1 dim, 0 off, null blank. */
  | {
      readonly kind: 'grid';
      readonly cells: readonly (0 | 1 | 2 | null)[];
      readonly rows: number;
      readonly legend: readonly string[];
    }
  /** One value per column joined by a line (null skips a column). */
  | { readonly kind: 'line'; readonly values: readonly (number | null)[]; readonly labels: readonly string[] }
  | { readonly kind: 'meters'; readonly rows: readonly WrappedMeter[] }
  | {
      readonly kind: 'receipt';
      readonly title: string;
      readonly lines: readonly { readonly label: string; readonly value: string }[];
      readonly total: { readonly label: string; readonly value: string };
      readonly note: string;
    }
  | { readonly kind: 'summary'; readonly rows: readonly { readonly label: string; readonly value: string }[] };

/** One card of the deck. */
export interface WrappedCard {
  readonly id: string;
  readonly category: WrappedCategory;
  /** Its place within its category (`2/5`); empty on the intro and outro. */
  readonly ord: string;
  readonly kicker: string;
  readonly hero: string;
  readonly unit: string;
  readonly copy: string;
  readonly visual: WrappedVisual;
  readonly foot?: string;
}

export type WrappedKeyAction = 'next' | 'prev' | 'pause' | 'mute' | 'star' | 'share' | 'close';

/** The deck action of key `id`, if it has one. */
export function wrappedKeyAction(id: string): WrappedKeyAction | undefined {
  switch (id) {
    case 'right':
    case 'space':
    case 'enter':
    case 'l':
      return 'next';
    case 'left':
    case 'h':
      return 'prev';
    case 'p':
      return 'pause';
    case 'm':
      return 'mute';
    case 's':
      return 'star';
    case 'g':
      return 'share';
    case 'escape':
    case 'q':
      return 'close';
    default:
      return undefined;
  }
}
