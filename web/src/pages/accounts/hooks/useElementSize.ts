import { useEffect, useRef, useState, type RefObject } from 'react';

export interface Size {
  width: number;
  height: number;
}

/**
 * The size of an element in CSS pixels, kept current as it resizes, for a
 * drawing laid out to fill its box (a lane, whose height the row sets).
 * Returns the ref to put on the element and its size, which is `fallback`
 * until it is measured.
 */
export function useElementSize<T extends Element>(fallback: Size): [RefObject<T | null>, Size] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(fallback);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box?.width && box.height) {
        const next = { width: Math.round(box.width), height: Math.round(box.height) };
        setSize(current => (current.width === next.width && current.height === next.height ? current : next));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, size];
}
