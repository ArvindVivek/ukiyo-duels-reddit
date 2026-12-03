// The screen shape every view lays itself out for. Reddit shows the expanded game as a tall phone
// sheet, a desktop modal, or full screen; the views pick their arrangement from this, never from
// the user agent.
import { useEffect, useState } from 'react';

/** phone: portrait and narrow. wide: landscape phones, tablets, desktop modals and full screen. */
export type LayoutMode = 'phone' | 'wide';

export type Layout = {
  mode: LayoutMode;
  width: number;
  height: number;
  /** True when the game fills the whole browser window (Reddit's full-screen view or a big modal). */
  fullscreen: boolean;
};

/**
 * Portrait below 700 px wide is the phone layout. 700 px is where two card rows plus the stage
 * stop fitting side by side; Reddit's desktop modal is wider than that.
 */
export const WIDE_MIN_WIDTH = 700;

function measure(): Layout {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const portrait = height >= width;
  return {
    mode: width < WIDE_MIN_WIDTH && portrait ? 'phone' : 'wide',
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
