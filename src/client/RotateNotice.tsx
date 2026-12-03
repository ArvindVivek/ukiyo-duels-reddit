// A phone held sideways has no room for the game (under 430 px tall). This full-screen notice blocks
// everything behind it and asks for the phone to be turned upright; it goes away on its own.
import { RotateCw } from 'lucide-react';
import { useLayout } from './layout';

/** Shorter than this and wider than tall is a phone on its side. */
const SIDEWAYS_MAX_HEIGHT = 430;

export function RotateNotice() {
  const { width, height } = useLayout();
  if (!(height < SIDEWAYS_MAX_HEIGHT && width > height)) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Turn your phone upright"
      data-testid="rotate-notice"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        background: 'var(--ink-line, #14110f)',
        color: 'var(--hud-text, #f4ead8)',
        textAlign: 'center',
      }}
    >
      <RotateCw size={48} aria-hidden="true" />
      <p className="display" style={{ fontSize: 24, margin: 0 }}>Turn your phone upright</p>
    </div>
  );
}
