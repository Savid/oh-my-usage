/**
 * The colour tokens, grouped as the Foundations docs present them, and the
 * contrast each must reach. Values live only in tokens.css; tokens.test.ts
 * fails if the two disagree. Other tokens are read from tokens.css itself.
 */

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Where content sits, back to front. */
export const SURFACE_COLORS = ['background', 'surface', 'raised'] as const;
export const BORDER_COLORS = ['border', 'border-strong'] as const;
export const TEXT_COLORS = ['foreground', 'muted'] as const;
export const ACCENT_COLORS = ['accent', 'accent-foreground', 'focus'] as const;
export const STATUS_COLORS = ['ok', 'warn', 'danger', 'info', 'info-subtle', 'warn-subtle', 'danger-subtle'] as const;
/** Marks that draw data with no provider's colour: the fallback gauge pair and the chart series. */
/** The chart series, in rank order: four that stay apart for colour-blind readers, then a rainbow. */
const SERIES_COLORS = [
  'series-1',
  'series-2',
  'series-3',
  'series-4',
  'series-5',
  'series-6',
  'series-7',
  'series-8',
  'series-9',
  'series-10',
  'series-11',
  'series-12',
  'series-13',
  'series-14',
  'series-15',
  'series-16',
  'series-17',
  'series-18',
  'series-19',
  'series-20',
  'series-21',
  'series-22',
  'series-23',
  'series-24',
] as const;
export const DATA_COLORS = ['meter', 'meter-track', ...SERIES_COLORS] as const;
/** The providers with a colour of their own; mono is for one whose mark is black and white. */
const PROVIDER_HUES = [
  'anthropic',
  'openai',
  'mono',
  'openrouter',
  'alibaba',
  'qwen',
  'aws',
  'azure',
  'cerebras',
  'cloudflare',
  'deepinfra',
  'deepseek',
  'devin',
  'exa',
  'fireworks',
  'gitlab',
  'google',
  'groq',
  'huggingface',
  'kagi',
  'kilo',
  'kimi',
  'lmstudio',
  'meta',
  'minimax',
  'mistral',
  'novita',
  'nvidia',
  'perplexity',
  'baidu',
  'sakana',
  'sambanova',
  'scaleway',
  'siliconflow',
  'snowflake',
  'stepfun',
  'tavily',
  'together',
  'venice',
  'vllm',
  'xiaomi',
  'zhipu',
] as const;
type ProviderHue = (typeof PROVIDER_HUES)[number];

/** Each provider's colour, and the dim step under it. */
export const PROVIDER_COLORS = PROVIDER_HUES.flatMap(hue => [hue, `${hue}-track` as const]) as readonly (
  ProviderHue | `${ProviderHue}-track`
)[];

/** The logo's gradient stops, first to last. */
export const BRAND_COLORS = ['mark-magenta', 'mark-iris', 'mark-cyan'] as const;

const TRACK_COLORS = ['meter-track', ...PROVIDER_HUES.map(hue => `${hue}-track` as const)] as const;

export const COLOR_TOKENS = [
  ...SURFACE_COLORS,
  ...BORDER_COLORS,
  ...TEXT_COLORS,
  ...ACCENT_COLORS,
  ...STATUS_COLORS,
  ...DATA_COLORS,
  ...PROVIDER_COLORS,
  ...BRAND_COLORS,
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

export interface ContrastRule {
  /** What the rule protects, as the docs name it. */
  name: string;
  foregrounds: readonly ColorToken[];
  backgrounds: readonly ColorToken[];
  /** WCAG 2.2 AA: 4.5 for text, 3 for outlines and marks. */
  minimum: number;
}

/** Every pair tokens.test.ts checks in both themes, and the Colours page shows. */
export const CONTRAST_RULES: readonly ContrastRule[] = [
  {
    name: 'Text and status colours on every surface',
    foregrounds: [...TEXT_COLORS, 'accent', 'ok', 'warn', 'danger', 'info'],
    backgrounds: SURFACE_COLORS,
    minimum: 4.5,
  },
  {
    name: 'Information on its tint',
    foregrounds: ['info', 'muted'],
    backgrounds: ['info-subtle'],
    minimum: 4.5,
  },
  {
    name: 'A notice: its words on its tint',
    foregrounds: ['foreground', 'muted'],
    backgrounds: ['warn-subtle', 'danger-subtle'],
    minimum: 4.5,
  },
  {
    name: "A notice's mark on its tint",
    foregrounds: ['warn'],
    backgrounds: ['warn-subtle'],
    minimum: 3,
  },
  {
    name: "A danger notice's mark on its tint",
    foregrounds: ['danger'],
    backgrounds: ['danger-subtle'],
    minimum: 3,
  },
  {
    name: 'Control outlines and the focus ring on every surface',
    foregrounds: ['border-strong', 'focus'],
    backgrounds: SURFACE_COLORS,
    minimum: 3,
  },
  {
    name: 'Text on an accent fill',
    foregrounds: ['accent-foreground'],
    backgrounds: ['accent'],
    minimum: 4.5,
  },
  {
    name: "Text and status figures over the glow of a row's chart",
    foregrounds: [...TEXT_COLORS, 'warn', 'danger'],
    backgrounds: TRACK_COLORS,
    minimum: 4.5,
  },
  {
    name: 'Gauge fills, chart lines and provider marks on a panel',
    foregrounds: ['meter', 'series-1', ...SERIES_COLORS.slice(4), ...PROVIDER_HUES],
    backgrounds: ['surface', 'raised'],
    minimum: 3,
  },
  {
    name: "The logo's gradient on the page and on a panel",
    foregrounds: BRAND_COLORS,
    backgrounds: ['surface', 'background'],
    minimum: 3,
  },
];

/** Colours no contrast rule covers, and why none needs to. */
export const CONTRAST_EXEMPT: Readonly<Partial<Record<ColorToken, string>>> = {
  border: 'separates; it identifies nothing you act on',
  'series-2': 'a chart line that is always named in a legend and listed in the table beside the chart',
  'series-3': 'a chart line that is always named in a legend and listed in the table beside the chart',
  'series-4': 'a chart line that is always named in a legend and listed in the table beside the chart',
};
