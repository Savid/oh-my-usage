import { useLayoutEffect, useRef, type JSX } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import type { FloatingProps } from './Floating.types';

/** How far it keeps from the point, and from the window's edges, in pixels. */
const GAP = 8;
/** How tall it grows before what it holds scrolls, in pixels: max-h-96. */
const MAX = 384;
/** How short it may be squeezed, in pixels. */
const MIN = 160;

/**
 * Something that floats above the page beside a point on a chart, free of
 * the edges of the panel the chart is in: right of the point where there is
 * room, left of it where not, from `top` down as far as the window allows. It
 * follows the point as the page scrolls or the window changes size.
 */
export function Floating({
  anchor,
  across,
  top,
  interactive = true,
  size = 'list',
  children,
}: FloatingProps): JSX.Element {
  const floatRef = useRef<HTMLDivElement>(null);
  const topRef = useRef(top);
  // The newest way to find its top, for when the page scrolls.
  useLayoutEffect(() => {
    topRef.current = top;
  });

  useLayoutEffect(() => {
    const element = floatRef.current;
    const chart = anchor.current;
    if (!element || !chart) return undefined;

    const place = (): void => {
      const box = chart.getBoundingClientRect();
      const x = box.left + across * box.width;
      const width = element.offsetWidth;
      const left = x + GAP + width <= window.innerWidth - GAP ? x + GAP : Math.max(GAP, x - GAP - width);
      const y = Math.max(GAP, topRef.current());
      element.style.left = `${left}px`;
      element.style.top = `${y}px`;
      element.style.maxHeight = `${Math.min(MAX, Math.max(MIN, window.innerHeight - y - GAP))}px`;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, across]);

  return createPortal(
    <div
      ref={floatRef}
      className={clsx(
        'fixed z-50 flex max-h-96 flex-col',
        size === 'list' ? 'w-80' : 'w-56',
        !interactive && 'pointer-events-none'
      )}
    >
      {children}
    </div>,
    document.body
  );
}
