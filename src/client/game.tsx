// The expanded game: draft, versus, duel, result. Loads the day once; while it loads the screen
// shows a skeleton in the draft's layout, and a failed load shows the themed fallback.
import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DayState } from '../shared/api';
import { RotateNotice } from './RotateNotice';
import { Draft } from './screens/Draft';
import { Duel } from './screens/Duel';
import { Result } from './screens/Result';
import { Versus } from './screens/Versus';
import { preloadStage } from './stage/webgl';
import { Tutorial } from './tutorial/Tutorial';
import { ErrorScreen, LoadingScreen, Toast } from './ui';
import { useDay } from './useDay';
import { useRun, type Snapshot } from './useRun';

type ScreenId = 'draft' | 'versus' | 'duel' | 'result';

function screenFor(snap: Snapshot): ScreenId {
  if (snap.phase === 'over' || (snap.mode === 'ranked' && snap.finish)) return 'result';
  if (snap.phase === 'draft') return 'draft';
  return snap.run.turn === 1 ? 'versus' : 'duel';
}

function Game({ day, tutorialDone, markTutorialDone }: { day: DayState; tutorialDone: boolean; markTutorialDone: () => void }) {
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const show = useCallback((text: string) => setToast({ text, id: Date.now() }), []);
  const clearToast = useCallback(() => setToast(null), []);
  const { ctl, snap } = useRun(day, show);
  const [screen, setScreen] = useState<ScreenId>(() => screenFor(snap));
  // How to play opens by itself on the first visit to the draft, and again from its button.
  const [tutorial, setTutorial] = useState(() => !tutorialDone && screenFor(snap) === 'draft');
  const closeTutorial = useCallback(() => {
    setTutorial(false);
    markTutorialDone();
  }, [markTutorialDone]);
  const openTutorial = useCallback(() => setTutorial(true), []);

  // The draft hands over to the versus screen once it has shown the sixth round landing.
  const toVersus = useCallback(() => setScreen('versus'), []);
  const current: ScreenId = screen;
  const toResult = useCallback(() => setScreen('result'), []);
  // Fetch the 3D stage while the versus card shows, so the duel opens on it.
  useEffect(() => {
    if (current === 'versus') preloadStage();
  }, [current]);

  return (
    <div className="app">
      {current === 'draft' && <Draft key={`${snap.mode}:${snap.run.seed}`} day={day} snap={snap} ctl={ctl} onDone={toVersus} onHelp={openTutorial} />}
      {current === 'versus' && <Versus day={day} snap={snap} onStart={() => setScreen('duel')} />}
      {current === 'duel' && <Duel day={day} snap={snap} ctl={ctl} onOver={toResult} />}
      {current === 'result' && <Result day={day} snap={snap} ctl={ctl} notice={show} onPractice={() => setScreen('draft')} />}
      {tutorial && <Tutorial rival={day.rival.fighter} onClose={closeTutorial} />}
      <Toast toast={toast} onDone={clearToast} />
      <RotateNotice />
    </div>
  );
}

export function App() {
  const { day, error, retry, tutorialDone, markTutorialDone } = useDay();
  if (error) return <ErrorScreen message={error} onRetry={retry} />;
  if (!day) return <LoadingScreen />;
  return <Game day={day} tutorialDone={tutorialDone} markTutorialDone={markTutorialDone} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
