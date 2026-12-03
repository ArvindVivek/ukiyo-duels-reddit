// The screen shape every view lays itself out for. Reddit shows the expanded game as a tall phone
// sheet, a small desktop pop-up (about 717x640), or full screen; the views pick their arrangement
// from this, never from the user agent. See docs/UI-REDESIGN.md.
import { useEffect, useState } from 'react';

/**
 * phone: portrait and narrow, one stacked column.
 * wide: room for side-by-side columns (a laptop, full screen).
 * compact: everything between: Reddit's desktop pop-up, an upright tablet, a phone on its side.
 * One column that uses the full width, with short rows.
 */
export type LayoutMode = 'phone' | 'compact' | 'wide';

export type Layout = {
  mode: LayoutMode;
  width: number;
  height: number;
  /** True when the game fills the whole browser window (Reddit's full-screen view or a big modal). */
  fullscreen: boolean;
};

/** Portrait below 700 px wide is the phone layout: past that a single 560 px column wastes the width. */
export const PHONE_MAX_WIDTH = 700;
/**
 * Side-by-side columns need this much room. The draft's round list (250 px or more) beside a pair
 * of options that each hold a card and its words stops fitting under 1000 px wide, and its six
 * rounds stacked beside both hands stop fitting under 600 px tall.
 */
export const WIDE_MIN_WIDTH = 1000;
export const WIDE_MIN_HEIGHT = 600;

export function layoutMode(width: number, height: number): LayoutMode {
  if (width < PHONE_MAX_WIDTH && height >= width) return 'phone';
  if (width >= WIDE_MIN_WIDTH && height >= WIDE_MIN_HEIGHT) return 'wide';
  return 'compact';
}

function measure(): Layout {
  const width = window.innerWidth;
  const height = window.innerHeight;
  return {
    mode: layoutMode(width, height),
    width,
    height,
    fullscreen: width >= screen.availWidth - 40 && height >= screen.availHeight - 160,
  };
}

export function useLayout(): Layout {
  const [layout, setLayout] = useState<Layout>(measure);
  useEffect(() => {
    const onResize = () => setLayout(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return layout;
}
