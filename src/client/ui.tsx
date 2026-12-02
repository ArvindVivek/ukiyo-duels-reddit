// Small shared pieces: portraits, health bars, the toast, and the themed error and loading screens.
import { useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { fighterName } from '../shared/daily/rival';
import { portraitSrc } from './faces';

export function Portrait({ fighter, size, side = 'rival' }: { fighter: string; size: number; side?: 'you' | 'rival' }) {
  return (
    <span className="portrait" data-side={side} style={{ width: size, height: size }}>
      <img src={portraitSrc(fighter)} alt={side === 'rival' ? `The ${fighterName(fighter)}` : 'You'} width={size} height={size} draggable={false} />
    </span>
  );
}

export function HpBar({ hp, max, label }: { hp: number; max: number; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
  return (
    <div className="hp" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={hp}>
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
