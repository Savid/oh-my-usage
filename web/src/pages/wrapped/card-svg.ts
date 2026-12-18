// Adapted from oh-my-pi v19.8.0, MIT. See /omp-wrapped-LICENSE.txt.
import type { WrappedCard, WrappedVisual, WrappedCategory } from './deck';
function visibleWidth(s: string): number {
  return Array.from(s).length;
}
function truncate(value: string, cols: number, mark = '…'): string {
  const chars = Array.from(value);
  return chars.length <= cols ? value : chars.slice(0, Math.max(0, cols - mark.length)).join('') + mark;
}
function wrap(value: string, cols: number): string[] {
  const rows: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/)) {
    if (line && visibleWidth(line + ' ' + word) > cols) {
      rows.push(line);
      line = '';
    }
    line += (line ? ' ' : '') + truncate(word, cols);
  }
  if (line) rows.push(line);
  return rows;
}
const WRAPPED_STOPS: Readonly<Record<WrappedCategory, readonly [string, string, string]>> = {
  intro: ['#ff2bd6', '#6a2bff', '#0b0b1e'],
  time: ['#1ed760', '#0c8a52', '#062a1b'],
  voice: ['#ff5ca8', '#9b2bd6', '#2a0a45'],
  models: ['#5b95ff', '#3b2fd6', '#0d0b3d'],
  agent: ['#ffb347', '#ff5f2e', '#4a1206'],
  projects: ['#36e3e8', '#1689a3', '#062a33'],
  outro: ['#f9f871', '#ff8a3d', '#2b0b3d'],
};
/**
 * mulberry32: a small seeded PRNG yielding uniform floats in [0, 1); shared so recorded seeds (ratchet splits,
 * stats bootstrap intervals) reproduce the same sequence everywhere.
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Frame size in px. */
export const WRAPPED_SCENE_WIDTH = 440;
export const WRAPPED_SCENE_HEIGHT = 760;
/** Time until the number and chart settle, in ms. */
export const WRAPPED_ENTRANCE_MS = 1200;

/** One frame of the deck. */
export interface WrappedScene {
  /** The card shown (the arriving one during a change). */
  readonly card: WrappedCard;
  /** Milliseconds since the card arrived. */
  readonly age: number;
  /** Leaving card and progress through the change, 0–1. */
  readonly change?: {
    readonly from: WrappedCard;
    /** Milliseconds since the leaving card arrived, so its starfield and scroller keep moving. */
    readonly fromAge?: number;
    readonly t: number;
  };
  /** One segment per card, the current one filled to `fill` (0–1). */
  readonly progress: { readonly index: number; readonly count: number; readonly fill: number };
  /** Caption under the card. */
  readonly footer: string;
}

const WIDTH = 400;
const HEIGHT = 690;
const PAD = 24;
const INNER = WIDTH - 2 * PAD;
const MID = INNER / 2;
/** Monospace advance per em for wrapping and truncation. */
const ADVANCE = 0.605;
const GOLD = '#ffd54a';

// The 160° gradient runs between the projections of the top-left and bottom-right corners.
function background(id: string, colors: readonly string[], middle: number): string {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="65.7" y1="-24" x2="334.3" y2="714">
		<stop stop-color="${colors[0]}"/><stop offset="${middle}" stop-color="${colors[1]}"/>
		${colors.length === 4 ? `<stop offset=".8" stop-color="${colors[2]}"/>` : ''}
		<stop offset="1" stop-color="${colors.at(-1)}"/></linearGradient>`;
}

const DEFS = `<defs>
	<clipPath id="card"><rect width="${WIDTH}" height="${HEIGHT}" rx="26"/></clipPath>
	<radialGradient id="page" cx="50%" cy="0%" r="71%"><stop stop-color="#1b1530"/><stop offset=".6" stop-color="#0b0b10"/></radialGradient>
	<radialGradient id="intro" cx="50%" cy="115%" r="163%" gradientTransform="translate(.28 0) scale(.44 1)">
		<stop stop-color="#5a0e7a"/><stop offset=".45" stop-color="#160b33"/><stop offset="1" stop-color="#05050d"/>
	</radialGradient>
	${background('time', WRAPPED_STOPS.time, 0.45)}
	${background('voice', WRAPPED_STOPS.voice, 0.55)}
	${background('models', WRAPPED_STOPS.models, 0.55)}
	${background('agent', WRAPPED_STOPS.agent, 0.5)}
	${background('projects', WRAPPED_STOPS.projects, 0.5)}
	${background('outro', ['#ff8a3d', '#c2185b', '#4a0e6e', '#1a0630'], 0.45)}
	<linearGradient id="rainbow"><stop stop-color="#ff2bd6"/><stop offset=".33" stop-color="#00e5ff"/><stop offset=".67" stop-color="#f9f871"/><stop offset="1" stop-color="#ff2bd6"/></linearGradient>
	<linearGradient id="copper"><stop stop-color="#ff2bd6"/><stop offset=".25" stop-color="#6a2bff"/><stop offset=".5" stop-color="#00e5ff"/><stop offset=".75" stop-color="#f9f871"/><stop offset="1" stop-color="#ff2bd6"/></linearGradient>
	<linearGradient id="sun"><stop stop-color="#fff"/><stop offset=".33" stop-color="#f9f871"/><stop offset=".67" stop-color="#ffd6f5"/><stop offset="1" stop-color="#fff"/></linearGradient>
	<linearGradient id="meter"><stop stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff"/></linearGradient>
</defs>`;

function rect(x: number, y: number, w: number, h: number, r = 0, fill = '#fff', opacity = 1): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" opacity="${opacity}"/>`;
}

function dot(x: number, y: number, r: number, halo = 0): string {
  return `<circle cx="${x}" cy="${y}" r="${r}" stroke="#fff" stroke-opacity=".25" stroke-width="${halo * 2}"/>`;
}

function text(x: number, y: number, value: string, size: number, attrs = ''): string {
  const body = value
    .normalize()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\p{Cc}/gu, ' ');
  return `<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${body}</text>`;
}

function fit(value: string, width: number, size: number, spacing = 0): string {
  return truncate(value, Math.floor(width / (size * ADVANCE + spacing)));
}

function lines(value: string, width: number, size: number, limit: number): string[] {
  const cols = Math.floor(width / (size * ADVANCE));
  const rows = wrap(value, cols);
  if (rows.length > limit) {
    rows[limit - 1] = `${truncate(rows[limit - 1]!, cols - 1, '')}…`;
    rows.length = limit;
  }
  return rows;
}

function clamp(t: number): number {
  return Math.max(0, Math.min(t, 1));
}

/** CSS cubic-bezier: find the parameter at elapsed time x, then read y. */
function bezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  if (t === 0 || t === 1) return t;
  let lo = 0;
  let hi = 1;
  let u = t;
  const sample = (a: number, b: number): number => 3 * (1 - u) * u * ((1 - u) * a + u * b) + u ** 3;
  for (let i = 0; i < 14; i++) {
    if (sample(x1, x2) < t) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return sample(y1, y2);
}

const stars = (() => {
  const random = seededRandom(0x57a2);
  const colors = ['#fff', '#cfe8ff', '#ffd6f5'];
  return Array.from({ length: 116 }, () => ({
    x: random() * WIDTH,
    y: random() * HEIGHT,
    r: 0.7 + random() * 1.1,
    color: colors[Math.floor(random() * colors.length)],
  }));
})();

function starfield(age: number): string {
  let svg = '';
  for (const [i, star] of stars.entries()) {
    const dx = (age * 200) / (i % 2 ? 7000 : 14000);
    const x = (star.x + WIDTH - (dx % WIDTH)) % WIDTH;
    svg += `<circle cx="${x}" cy="${star.y}" r="${star.r}" fill="${star.color}" opacity="${i % 2 ? 0.5 : 0.85}"/>`;
  }
  return svg;
}

/** A visual in local coordinates; the card pins its bottom edge above the foot. */
interface Picture {
  height: number;
  svg: string;
}

type Visual<K extends WrappedVisual['kind']> = Extract<WrappedVisual, { kind: K }>;

function legend(entries: { label: string; color?: string; opacity?: number }[], y: number): Picture {
  let svg = '';
  let x = 0;
  for (const entry of entries) {
    const label = fit(entry.label, INNER - 12, 9.5);
    const width = 12 + visibleWidth(label) * 9.5 * ADVANCE;
    if (x + width > INNER) {
      x = 0;
      y += 16;
    }
    svg += rect(x, y + 2, 8, 8, 2, entry.color, entry.opacity);
    svg += text(x + 12, y + 10, label, 9.5);
    x += width + 12;
  }
  return { height: y + 12, svg: `<g opacity=".85">${svg}</g>` };
}

/** Centre on a column, keeping the first and last labels inside the plot. */
function plotLabel(x: number, y: number, label: string, size: number, style: string): string {
  const half = (visibleWidth(label) * size * ADVANCE) / 2;
  return text(Math.max(half, Math.min(INNER - half, x)), y, label, size, `text-anchor="middle" ${style}`);
}

function axis(labels: readonly string[], y: number): string {
  const slot = (INNER + 3) / labels.length;
  let svg = '';
  labels.forEach((label, i) => {
    if (label) svg += plotLabel((i + 0.5) * slot - 1.5, y, label, 9, 'opacity=".75"');
  });
  return svg;
}

function bars(v: Visual<'bars'>, t: number): Picture {
  const slot = (INNER + 3) / v.values.length;
  const width = v.second ? (slot - 4) / 2 : slot - 3;
  const max = Math.max(1, ...v.values);
  const max2 = v.second ? Math.max(1, ...v.second) : 1;
  let svg = '';
  v.values.forEach((value, i) => {
    const x = i * slot;
    const hot = v.hot.includes(i);
    const h = Math.max(2, (120 * t * value) / max);
    svg += rect(x, 136 - h, width, h, 3, '#fff', hot || v.second ? 1 : 0.45);
    if (v.second) {
      const h2 = Math.max(2, (120 * t * (v.second[i] ?? 0)) / max2);
      svg += rect(x + width + 1, 136 - h2, width, h2, 3, GOLD);
    }
    if (hot && v.peak) svg += plotLabel(x + width / 2, 10, v.peak, 10, 'font-weight="800"');
  });
  svg += axis(v.labels, 149);
  if (!v.legend) return { height: 151, svg };
  const key = legend([{ label: v.legend[0] }, { label: v.legend[1], color: GOLD }], 157);
  return { height: key.height, svg: svg + key.svg };
}

function line(v: Visual<'line'>, t: number): Picture {
  const known = v.values.filter(n => n !== null);
  const min = Math.min(...known);
  const range = Math.max(1, Math.max(...known) - min);
  const slot = (INNER + 3) / v.values.length;
  let svg = axis(v.labels, 133);
  let path = '';
  let previous: { x: number; y: number } | undefined;
  let point = 0;
  for (const [i, n] of v.values.entries()) {
    if (n === null) continue;
    const x = (i + 0.5) * slot - 1.5;
    const y = 109 - (88 * (n - min)) / range;
    const end = t * INNER;
    if (x > end) {
      if (previous) path += `L${end} ${previous.y + ((y - previous.y) * (end - previous.x)) / (x - previous.x)}`;
      break;
    }
    path += `${previous ? 'L' : 'M'}${x} ${y}`;
    svg += rect(x - 1, y, 2, 120 - y, 0, '#fff', 0.25) + dot(x, y, 5, 3);
    if (point === 0 || point === known.length - 1) {
      const offset = ((point === 0 ? -1 : 1) * `${n}`.length * 11 * ADVANCE) / 2;
      svg += plotLabel(x + offset, y - 10, `${n}`, 11, 'font-weight="800"');
    }
    previous = { x, y };
    point++;
  }
  if (path) svg = `<path d="${path}" stroke="#fff" fill="none" stroke-width="2"/>${svg}`;
  return { height: 135, svg };
}

function receipt(v: Visual<'receipt'>): Picture {
  const totalY = 47 + v.lines.length * 18;
  const height = totalY + 49;
  let svg = `<g transform="rotate(-1.5 ${MID} ${height / 2})" fill="#222">`;
  svg += rect(0, 6, INNER, height, 6, '#000', 0.2) + rect(0, 0, INNER, height, 6, '#fbfaf6');
  svg += text(MID, 23, v.title, 11.5, 'text-anchor="middle" font-weight="800" letter-spacing="2"');
  v.lines.forEach((row, i) => {
    const y = 45 + i * 18;
    svg += text(14, y, row.label, 11.5) + text(INNER - 14, y, row.value, 11.5, 'text-anchor="end"');
  });
  svg += `<path d="M14 ${totalY}h324" stroke="#999" stroke-dasharray="4 3"/>`;
  svg += text(14, totalY + 18, v.total.label, 11.5, 'font-weight="800"');
  svg += text(INNER - 14, totalY + 18, v.total.value, 11.5, 'text-anchor="end" font-weight="800"');
  svg += text(MID, totalY + 36, v.note, 9, 'text-anchor="middle" fill="#777"');
  return { height, svg: `${svg}</g>` };
}

function visual(v: WrappedVisual, t: number, age: number): Picture {
  let svg = '';
  switch (v.kind) {
    case 'stars': {
      const x = WIDTH - PAD - (((age + 2200) % 22000) / 22000) * (WIDTH + visibleWidth(v.scroller) * 15 * ADVANCE);
      svg += rect(-PAD, 0, WIDTH, 6, 0, 'url(#copper)', 0.85) + rect(-PAD, 42, WIDTH, 6, 0, 'url(#copper)', 0.85);
      svg += text(x, 30, v.scroller, 15, 'font-weight="700" fill="#7ee0ff"');
      return { height: 48, svg };
    }
    case 'ring': {
      const length = Math.PI * 144;
      svg += `<g transform="rotate(-90 ${MID} 80)" stroke="#fff" stroke-width="16" fill="none">
				<circle cx="${MID}" cy="80" r="72" opacity=".18"/>
				<circle cx="${MID}" cy="80" r="72" stroke-dasharray="${length * clamp(v.value) * t} ${length}"/></g>`;
      svg += text(MID, 83, v.label, 30, 'text-anchor="middle" font-weight="900"');
      svg += text(MID, 99, v.caption, 9, 'text-anchor="middle" opacity=".8"');
      return { height: 160, svg };
    }
    case 'bars':
      return bars(v, t);
    case 'books': {
      const left = MID - (v.count * 18 - 3) / 2;
      const colors = ['#fff', '#ffd6ec', GOLD, '#fff'];
      for (let i = 0; i < v.count * t; i++) {
        const n = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
        const h = 72 + Math.round((n - Math.floor(n)) * 48);
        const x = left + i * 18;
        svg += rect(x, 120 - h, 15, h, 2, colors[i % 4], i % 4 === 3 ? 0.6 : 1);
        svg += rect(x + 12, 120 - h, 3, h, 1, '#000', 0.12);
      }
      return { height: 123, svg: svg + rect(0, 120, INNER, 3, 0, '#fff', 0.7) };
    }
    case 'grid': {
      const big = v.rows !== 7;
      const cols = big ? 14 : Math.ceil(v.cells.length / 7);
      const gap = big ? 4 : 1.5;
      const step = (INNER + gap) / cols;
      const h = big ? 14 : 6;
      for (let i = 0; i < v.cells.length * t; i++) {
        const cell = v.cells[i];
        if (cell == null) continue;
        const col = big ? i % cols : Math.floor(i / 7);
        const row = big ? Math.floor(i / cols) : i % 7;
        svg += rect(col * step, row * (h + gap), step - gap, h, 1.5, '#fff', cell === 2 ? 1 : cell === 1 ? 0.45 : 0.12);
      }
      const height = v.rows * (h + gap) - gap;
      if (!v.legend.length) return { height, svg };
      const key = legend(
        v.legend.map((label, i) => ({ label, opacity: [1, 0.45, 0.12][i] })),
        height + 6
      );
      return { height: key.height, svg: svg + key.svg };
    }
    case 'line':
      return line(v, t);
    case 'meters':
      v.rows.forEach((row, i) => {
        const y = i * 22;
        svg += text(0, y + 11, fit(row.label, 149, 11.5), 11.5, 'font-weight="700"');
        svg += rect(156, y, 140, 14, 7, '#fff', 0.16);
        svg += rect(156, y, 140 * t * (row.value > 0 ? Math.max(0.02, row.value) : 0), 14, 7, 'url(#meter)');
        svg += text(INNER, y + 11, fit(row.text, 44, 10.5), 10.5, 'text-anchor="end" opacity=".85"');
      });
      return { height: v.rows.length * 22 - 8, svg };
    case 'receipt':
      return receipt(v);
    case 'summary': {
      const height = v.rows.length * 34 + 12;
      svg += rect(0, 0, INNER, height, 14, '#000', 0.22);
      v.rows.forEach((row, i) => {
        const y = 28 + i * 34;
        const width = INNER - 44 - visibleWidth(row.label) * 14 * ADVANCE;
        svg += `<g opacity="${clamp(3 * t - (2 * i) / v.rows.length)}">`;
        svg += text(16, y, row.label, 14);
        svg += text(INNER - 16, y, fit(row.value, width, 14), 14, 'text-anchor="end" font-weight="800"');
        if (i + 1 < v.rows.length) svg += rect(16, y + 12, INNER - 32, 1, 0, '#fff', 0.18);
        svg += '</g>';
      });
      return { height, svg };
    }
  }
}

function cardSvg(card: WrappedCard, age: number): string {
  const t = 1 - (1 - clamp(age / WRAPPED_ENTRANCE_MS)) ** 3;
  const intro = card.category === 'intro';
  const outro = card.category === 'outro';
  const picture = visual(card.visual, t, age);
  const foot = card.foot ? lines(card.foot, INNER, 10, 2) : [];
  const caption = 'caption' in card.visual && card.visual.kind !== 'ring' ? card.visual.caption : undefined;
  const bottom = HEIGHT - PAD - (foot.length ? 8 + foot.length * 12 : 0);
  const top = bottom - picture.height - (caption ? 19 : 0);
  let svg = `<g clip-path="url(#card)">${rect(0, 0, WIDTH, HEIGHT, 0, `url(#${card.category})`)}`;
  if (intro) svg += `<rect x=".5" y=".5" width="399" height="689" rx="26" fill="none" stroke="#ff2bd6" opacity=".45"/>`;
  if (wrappedCardMoves(card)) svg += starfield(age);
  svg += `<g transform="translate(${PAD} 0)">`;
  // The progress bar tracks the selection. The deck's category numbers would skip and restart here.
  if (card.ord) svg += text(INNER, 35, card.ord, 12, 'text-anchor="end" font-weight="800" opacity=".75"');
  const spacing = intro ? 4 : 1.6;
  const kicker = fit(card.kicker.toUpperCase(), INNER, 11, spacing);
  svg += text(
    0,
    35,
    kicker,
    11,
    `letter-spacing="${spacing}" font-weight="800" opacity=".85" fill="${intro ? '#7ee0ff' : '#fff'}"`
  );
  const size = intro || outro ? 96 : Math.min(66, Math.floor(INNER / Math.max(1, visibleWidth(card.hero) * ADVANCE)));
  const tracking = size >= 66 ? -2.5 : size === 44 ? -1.4 : -1;
  const fill = intro ? 'url(#rainbow)' : outro ? 'url(#sun)' : '#fff';
  let hero = card.hero;
  if (t < 1 && /^\d{1,3}(,\d{3})*$/.test(hero))
    hero = Math.round(Number(hero.replaceAll(',', '')) * t).toLocaleString('en-US');
  svg += text(
    0,
    51 + size * 0.8,
    fit(hero, INNER, size, tracking),
    size,
    `letter-spacing="${tracking}" font-weight="900" fill="${fill}"`
  );
  let y = 51 + size * 0.95;
  if (card.unit) {
    y += 8;
    if (intro) {
      svg += text(0, y + 14, card.unit.toUpperCase(), 15, 'letter-spacing="5" font-weight="800" fill="#ff8fe8"');
      y += 18;
    } else {
      for (const row of lines(card.unit, INNER, 18, 2)) {
        svg += text(0, y + 16, row, 18, 'font-weight="800" opacity=".95"');
        y += 22;
      }
    }
  }
  y += 14;
  for (const row of lines(card.copy, INNER, 15, Math.max(1, Math.floor((top - y - 14) / 21)))) {
    svg += text(0, y + 16, row, 15, 'opacity=".93"');
    y += 21;
  }
  svg += `<g transform="translate(0 ${top})">${picture.svg}</g>`;
  if (caption) svg += text(MID, bottom - 2, caption, 10.5, 'text-anchor="middle" opacity=".75"');
  foot.forEach((row, i) => {
    svg += text(0, bottom + 18 + i * 12, row, 10, 'opacity=".6"');
  });
  return `${svg}</g></g>`;
}

/** Only the intro's starfield and scroller keep moving after the entrance. */
function wrappedCardMoves(card: WrappedCard): boolean {
  return card.visual.kind === 'stars';
}

/** A standalone SVG of the entire frame, including the segmented progress bar and caption. */
export function wrappedSceneSvg(scene: WrappedScene): string {
  const {
    card,
    age,
    change,
    progress: { index, count, fill },
  } = scene;
  const width = WRAPPED_SCENE_WIDTH;
  const height = WRAPPED_SCENE_HEIGHT;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="ui-monospace, SF Mono, Menlo, DejaVu Sans Mono, Consolas, monospace" fill="#fff">${DEFS}`;
  svg += rect(0, 0, width, height, 0, 'url(#page)');
  const segment = (WIDTH + 3) / count - 3;
  for (let i = 0; i < count; i++) {
    const x = 20 + i * (segment + 3);
    svg += rect(x, 18, segment, 3, 1.5, '#fff', i < index ? 1 : 0.22);
    if (i === index) svg += rect(x, 18, segment * fill, 3, 1.5);
  }
  svg += '<g transform="translate(20 33)">';
  if (index < count - 1)
    svg += `<g transform="translate(200 357) scale(.96) rotate(2) translate(-200 -345)">${rect(0, 0, WIDTH, HEIGHT, 26, '#fff', 0.06)}</g>`;
  const arriving = cardSvg(card, age);
  if (change && change.t < 1) {
    // Project rotateX / rotateY onto the SVG plane, pivoting at the card's bottom centre.
    const rise = 1 - bezier(change.t, 0.2, 0.8, 0.2, 1);
    const scale = 1 - 0.08 * rise;
    const fly = bezier(change.t, 0.5, 0, 0.9, 0.5);
    const leaving = cardSvg(change.from, change.fromAge ?? WRAPPED_ENTRANCE_MS + age);
    const riseY = scale * Math.cos((14 * rise * Math.PI) / 180);
    const flyX = Math.cos((38 * fly * Math.PI) / 180);
    svg += `<g opacity="${1 - 0.8 * rise}" transform="translate(200 ${HEIGHT + 26 * rise})
			scale(${scale} ${riseY}) translate(-200 -690)">${arriving}</g>`;
    svg += `<g opacity="${1 - fly}" transform="translate(${200 - 520 * fly} ${HEIGHT - 30 * fly})
			rotate(${-22 * fly}) scale(${flyX} 1) translate(-200 -690)">${leaving}</g>`;
  } else svg += arriving;
  const footer = text(width / 2, 747, fit(scene.footer, WIDTH, 12), 12, 'text-anchor="middle" opacity=".6"');
  return `${svg}</g>${footer}</svg>`;
}

/** The same card artwork at display resolution, without the export frame. */
export function cardImage(card: WrappedCard, age: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 690" width="800" height="1380" font-family="ui-monospace, Menlo, DejaVu Sans Mono, monospace" fill="#fff">${DEFS}${cardSvg(card, age)}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
