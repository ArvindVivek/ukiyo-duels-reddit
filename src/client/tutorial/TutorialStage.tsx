// The stage behind How to play's one turn: the real 3D stage playing a scripted TurnOutcome list.
// Loaded lazily, like the duel's stage, so the tutorial costs nothing until step 3; without
// WebGL the stage draws its own 2D backdrop and still reports when each turn lands.
import { lazy, Suspense } from 'react';
import type { ScriptedStageProps } from '../stage/ScriptedStage';
import { StageBackdrop, StageBoundary } from '../stage/StageBoundary';

export type TutorialStageProps = ScriptedStageProps;

const ScriptedStage = lazy(() => import('../stage/ScriptedStage'));

export function TutorialStage(props: TutorialStageProps) {
  return (
    <StageBoundary>
      <Suspense fallback={<StageBackdrop />}>
        <ScriptedStage {...props} />
      </Suspense>
    </StageBoundary>
  );
}
