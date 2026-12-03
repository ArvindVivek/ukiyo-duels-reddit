// The duel stage on its own, playing a scripted list of turns: for the tutorial, which shows real
// fighters acting out turns it chose. No HUD here; the caller draws its own over the stage.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FighterId } from '../../shared/daily/rival';
import { fighterName } from '../../shared/daily/rival';
import { RIVAL, YOU } from '../../shared/daily/run';
import type { TurnOutcome } from '../../shared/engine/turns';
import type { CardId } from '../../shared/engine/types';
import { Portrait } from '../ui';
import type { ArenaId, Cue, Quality } from './contracts';
import { outcomePlayback, stageFighters, TURN_BUDGET_MS } from './duelShow';
import { hasWebGL } from './webgl';

const BattleStage = lazy(() => import('./BattleStage'));

/** How far past its budget a turn may run (a slow device) before it lands as if skipped; as Duel.tsx. */
const LATE_GRACE_MS = 1500;

const now = () => performance.now();

export interface ScriptedStageProps {
  /** The rival's fighter; you are the Ronin (or the Kunoichi when the rival is the Ronin). */
  rival: FighterId;
  /** Both hands in slot order, so a played card's slot names the right card. */
  hands: { you: readonly CardId[]; rival: readonly CardId[] };
  maxHp: { you: number; rival: number };
  /** The scripted turns, fighter ids YOU / RIVAL (shared/daily/run). Keep the array stable (a constant or useMemo). */
  turns: readonly TurnOutcome[];
  /** The turn to play now; -1 keeps both fighters idle. Raising it while a turn plays lands that turn at once. */
  step: number;
  /** Once turns[step] has played out (a slow device's turn lands on a watchdog). Not called for a turn cut short by a new step. */
  onTurnEnd?: (step: number) => void;
  /** Every director cue as the clock passes it, for syncing callouts to the action. */
  onCue?: (cue: Cue, step: number) => void;
  /** Once the stage shows its first finished frame (at once without WebGL), so the caller can lift a loader. */
  onReady?: () => void;
  /** Default the bridge. */
  arena?: ArenaId;
}

/**
 * The tutorial's stage. Import it normally (not lazily): it lazy-loads the 3D chunk itself, and
 * without WebGL draws the 2D backdrop with both portraits while the same clock paces the turns, so
 * `onTurnEnd` still fires. It fills its parent, which must be positioned (relative or absolute).
 * Each turn's starting health is the previous outcome's `hp`, or `maxHp` for the first. Reduced
 * motion follows the OS setting.
 *
 *   const turns = useMemo(() => scriptedOutcomes(), []);
 *   <div style={{ position: 'relative', height: 360 }}>
 *     <ScriptedStage rival="ronin" hands={hands} maxHp={{ you: 25, rival: 25 }} turns={turns} step={step} onTurnEnd={(i) => setStep(i + 1)} />
 *   </div>
 */
export default function ScriptedStage({ rival, hands, maxHp, turns, step, onTurnEnd, onCue, onReady, arena = 'nihonbashi' }: ScriptedStageProps) {
  const [webgl] = useState(hasWebGL);
  const [reduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [quality] = useState<Quality>(() => ((navigator.hardwareConcurrency ?? 4) >= 6 ? 'high' : 'medium'));
  const fighters = useMemo(() => stageFighters(rival, `The ${fighterName(rival)}`), [rival]);
  const [ended, setEnded] = useState(-1);

  const cb = useRef({ onTurnEnd, onCue, onReady });
  useLayoutEffect(() => {
    cb.current = { onTurnEnd, onCue, onReady };
  });
  // The 2D backdrop has nothing to load; the 3D stage reports its own first frame.
  useEffect(() => {
    if (!webgl) cb.current.onReady?.();
  }, [webgl]);

  // Hands and max health by value, so a parent passing fresh object literals does not restart a turn.
  const setupKey = JSON.stringify([hands, maxHp]);
  const outcome = step >= 0 ? turns[step] : undefined;
  const prevHp = step > 0 ? turns[step - 1]?.hp : undefined;
  const playback = useMemo(() => {
    if (!outcome) return null;
    const [h, m] = JSON.parse(setupKey) as [ScriptedStageProps['hands'], ScriptedStageProps['maxHp']];
    const before = prevHp ?? { [YOU]: m.you, [RIVAL]: m.rival };
    return outcomePlayback(outcome, { hands: h, maxHp: m, before, reducedMotion: reduced }, now());
  }, [outcome, prevHp, setupKey, reduced]);

  // Tick the clock each frame, relay cues, and land a turn that a slow device cannot keep up with.
  useEffect(() => {
    if (!playback) return;
    const at = step;
    let raf = 0;
    const frame = () => {
      playback.tick(now());
      if (!playback.done()) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const offCue = playback.subscribe((cue) => cb.current.onCue?.(cue, at));
    const offDone = playback.onDone(() => {
      setEnded(at);
      cb.current.onTurnEnd?.(at);
    });
    const watchdog = window.setTimeout(() => playback.skip(), Math.min(playback.plan.totalMs, TURN_BUDGET_MS) + LATE_GRACE_MS);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(watchdog);
      offCue();
      offDone();
      if (!playback.done()) playback.skip();
    };
  }, [playback, step]);

  const last = turns[Math.min(step, turns.length - 1)];
  const over = step >= 0 && ended === step && last?.over;
  const won = last?.winnerId === YOU;
  const pose = over ? { near: won ? ('victory' as const) : ('defeat' as const), far: won ? ('defeat' as const) : ('victory' as const) } : { near: 'ready' as const, far: 'ready' as const };

  return (
    <div className="sstage">
      {webgl ? (
        <Suspense fallback={<div className="duel-sky" />}>
          <BattleStage arena={arena} fighters={fighters} playback={ended === step ? null : playback} pose={pose} quality={quality} reducedMotion={reduced} onReady={onReady} />
        </Suspense>
      ) : (
        <div className="duel-sky" data-testid="stage-2d">
          <div className="duel-2d" aria-hidden="true">
            <span className="duel-2d-far">
              <Portrait fighter={rival} size={88} />
            </span>
            <span className="duel-2d-near">
              <Portrait fighter={fighters.near.wanderer} size={88} side="you" />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
