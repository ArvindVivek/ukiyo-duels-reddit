// The stage behind How to play's one turn. The only file that touches the stage API, so the 3D
// stage swaps in here alone.
//
// TODO(stage): once rework-stage is merged, replace the body of this file below the props type with:
//
//   import { lazy, Suspense } from 'react';
//   import { StageBackdrop, StageBoundary } from '../stage/StageBoundary';
//   const ScriptedStage = lazy(() => import('../stage/ScriptedStage'));
//   export function TutorialStage(props: TutorialStageProps) {
//     return (
//       <StageBoundary>
//         <Suspense fallback={<StageBackdrop />}>
//           <ScriptedStage {...props} />
//         </Suspense>
//       </StageBoundary>
//     );
//   }
//
// and the props type with `import type { ScriptedStageProps as TutorialStageProps } from '../stage/ScriptedStage'`.
// Until then this is a 2D stand-in with the same props and timing contract: raising `step` plays
// that turn, and `onTurnEnd(step)` fires when it lands.
import { useEffect } from 'react';
import type { FighterId } from '../../shared/daily/rival';
import type { TurnOutcome } from '../../shared/engine/turns';
import type { CardId } from '../../shared/engine/types';
import type { ArenaId, Cue } from '../stage/contracts';
import { StageFallback } from '../stage/StageBoundary';

/** Mirrors ScriptedStageProps on rework-stage (src/client/stage/ScriptedStage.tsx). */
export interface TutorialStageProps {
  rival: FighterId;
  hands: { you: readonly CardId[]; rival: readonly CardId[] };
  maxHp: { you: number; rival: number };
  turns: readonly TurnOutcome[];
  /** The turn to play now; -1 = both idle. */
  step: number;
  onTurnEnd?: (step: number) => void;
  onCue?: (cue: Cue, step: number) => void;
  arena?: ArenaId;
}

/** How long the stand-in's turn takes before it lands, close to a quick 3D strike. */
const STAND_IN_TURN_MS = 700;

export function TutorialStage({ step, onTurnEnd }: TutorialStageProps) {
  useEffect(() => {
    if (step < 0) return;
    const t = window.setTimeout(() => onTurnEnd?.(step), STAND_IN_TURN_MS);
    return () => window.clearTimeout(t);
  }, [step, onTurnEnd]);
  return <StageFallback />;
}
