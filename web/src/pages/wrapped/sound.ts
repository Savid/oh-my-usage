import { TrackerSynth } from './tracker';
import { KEYGEN_SONG } from './song';

/** Queue short buffers so the original tracker can play immediately on a click. */
export function soundtrack(): () => void {
  const ctx = new AudioContext();
  const synth = new TrackerSynth(KEYGEN_SONG, ctx.sampleRate);
  let next = ctx.currentTime;
  function fill(): void {
    next = Math.max(next, ctx.currentTime);
    while (next < ctx.currentTime + 0.6) {
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate / 4), ctx.sampleRate);
      synth.render(buffer.getChannelData(0));
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(next);
      next += buffer.duration;
    }
  }
  fill();
  const timer = window.setInterval(fill, 150);
  return () => {
    clearInterval(timer);
    void ctx.close();
  };
}
