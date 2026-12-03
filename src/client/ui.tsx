// Small shared pieces: portraits, health bars, the toast, and the themed error and loading screens.
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, UserRound } from 'lucide-react';
import { fighterName } from '../shared/daily/rival';
import { portraitSrc } from './faces';

/**
 * A fighter's face in a ring. A person icon sits under the picture, so the ring is never blank while
 * the picture loads (or if it fails); the picture fades in over it once it is in.
 */
export function Portrait({ fighter, size, side = 'rival' }: { fighter: string; size: number; side?: 'you' | 'rival' }) {
  const [state, setState] = useState<'loading' | 'in' | 'failed'>('loading');
  const src = portraitSrc(fighter);
  const img = useRef<HTMLImageElement>(null);
  // A cached picture can finish before React attaches onLoad: read it once on mount.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth > 0) setState('in');
  }, [src]);
  return (
    <span className="portrait" data-side={side} data-img={state} style={{ width: size, height: size }}>
      <UserRound className="portrait-icon" aria-hidden="true" />
      {state !== 'failed' && (
        <img
          ref={img}
          src={src}
          alt={side === 'rival' ? `The ${fighterName(fighter)}` : 'You'}
          width={size}
          height={size}
          draggable={false}
          onLoad={() => setState('in')}
          onError={() => {
            console.warn('[ui] portrait failed to load', src);
            setState('failed');
          }}
        />
      )}
    </span>
  );
}

/**
 * A health bar with its number on it. With a `side` it takes that fighter's color (you blue, the
 * rival red) and the rival's drains toward its own portrait, on the right.
 */
export function HpBar({ hp, max, label, side }: { hp: number; max: number; label: string; side?: 'you' | 'rival' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
  return (
    <div className="hp" data-side={side} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={hp}>
      <div className="hp-ghost" style={{ width: `${pct}%` }} />
      <div className="hp-fill" data-low={pct <= 30 ? '' : undefined} style={{ width: `${pct}%` }} />
      <div className="hp-num">
        {Math.max(0, hp)} / {max}
      </div>
    </div>
  );
}

/** One message at a time, gone after a few seconds (`id` restarts the timer for a repeat). */
export function Toast({ toast, onDone }: { toast: { text: string; id: number } | null; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(onDone, 3200);
    return () => window.clearTimeout(t);
  }, [toast, onDone]);
  if (!toast) return null;
  return (
    <div className="toast fade-in" role="status" aria-live="polite" key={toast.id}>
      {toast.text}
    </div>
  );
}

/** The themed fallback: never a raw error or a blank screen. Details went to the console. */
export function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="app">
      <div className="screen center" style={{ gap: 16, textAlign: 'center' }}>
        <div className="display" style={{ fontSize: 30 }}>
          The lanterns flickered
        </div>
        <p className="hint" style={{ maxWidth: 300, fontSize: 16 }}>
          {message}
        </p>
        <button type="button" className="btn btn-gold" onClick={onRetry}>
          <RotateCcw className="btn-icon" aria-hidden="true" /> Try again
        </button>
      </div>
    </div>
  );
}

/** The game screen's loading state, in the draft's final layout. */
export function LoadingScreen() {
  return (
    <div className="app">
      <div className="screen" aria-busy="true" aria-label="Loading today's duel">
        <div className="skel" style={{ height: 22, width: 140, margin: '4px auto 0' }} />
        <div className="skel" style={{ height: 34, width: 220, margin: '0 auto' }} />
        <div className="grow center" style={{ gap: 16 }}>
          <div style={{ display: 'flex', gap: 10 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="skel cs-draft" style={{ width: 'var(--w)', height: 'calc(var(--w) * 1.41)' }} />
            ))}
          </div>
          <div className="spinner" />
        </div>
        <div className="skel" style={{ height: 72 }} />
      </div>
    </div>
  );
}
