import type { Wrapped } from '@/api';
import { GifWriter } from './gif';
import { WRAPPED_SCENE_WIDTH as width, WRAPPED_SCENE_HEIGHT as height, wrappedSceneSvg } from './card-svg';
import { buildCards } from './cards';
import { WRAPPED_TRANSITION_MS } from './deck';

/** Rasterize locally. Only the redacted deck is ever passed to the encoder. */
export async function saveGif(report: Wrapped, ids: Set<string>, signal: AbortSignal): Promise<void> {
  const cards = buildCards(report, true).filter(card => ids.has(card.id));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  const writer = new GifWriter(width, height);
  const image = new Image();
  for (const [index, card] of cards.entries()) {
    const previous = cards[index - 1];
    for (let age = 0; age <= 1200; age += 100) {
      signal.throwIfAborted();
      const svg = wrappedSceneSvg({
        card,
        age,
        change: previous ? { from: previous, t: age / WRAPPED_TRANSITION_MS } : undefined,
        progress: { index, count: cards.length, fill: age / 1200 },
        footer: 'omp Wrapped ' + report.year + ' · oh-my-usage',
      });
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await image.decode();
      ctx.drawImage(image, 0, 0);
      writer.add(new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer), age === 1200 ? 2500 : 100);
    }
  }
  signal.throwIfAborted();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([writer.finish()], { type: 'image/gif' }));
  link.download = 'omp-wrapped-' + report.year + '.gif';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
