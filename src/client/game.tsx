// The expanded game: draft, versus, duel, result. Loads the day once; while it loads the screen
// shows a skeleton in the draft's layout, and a failed load shows the themed fallback.
import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DayState } from '../shared/api';
import { Draft } from './screens/Draft';
import { Duel } from './screens/Duel';
import { Result } from './screens/Result';
import { Versus } from './screens/Versus';
import { preloadStage } from './stage/webgl';
import { ErrorScreen, LoadingScreen, Toast } from './ui';
import { useDay } from './useDay';
import { useRun, type Snapshot } from './useRun';

type ScreenId = 'draft' | 'versus' | 'duel' | 'result';

function screenFor(snap: Snapshot): ScreenId {
  if (snap.phase === 'over' || (snap.mode === 'ranked' && snap.finish)) return 'result';
  if (snap.phase === 'draft') return 'draft';
  return snap.run.turn === 1 ? 'versus' : 'duel';
}

function Game({ day }: { day: DayState }) {
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const show = useCallback((text: string) => setToast({ text, id: Date.now() }), []);
  const clearToast = useCallback(() => setToast(null), []);
  const { ctl, snap } = useRun(day, show);
  const [screen, setScreen] = useState<ScreenId>(() => screenFor(snap));
  const draftDone = snap.phase !== 'draft';

  // The draft hands over to the versus screen by itself once the sixth card is taken.
  const current: ScreenId = screen === 'draft' && draftDone ? 'versus' : screen;
  const toResult = useCallback(() => setScreen('result'), []);
  // Fetch the 3D stage while the versus card shows, so the duel opens on it.
  useEffect(() => {
    if (current === 'versus') preloadStage();
  }, [current]);

  return (
    <div className="app">
      {current === 'draft' && <Draft day={day} snap={snap} ctl={ctl} />}
      {current === 'versus' && <Versus day={day} snap={snap} onStart={() => setScreen('duel')} />}
      {current === 'duel' && <Duel day={day} snap={snap} ctl={ctl} onOver={toResult} />}
      {current === 'result' && <Result day={day} snap={snap} ctl={ctl} notice={show} onPractice={() => setScreen('draft')} />}
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}

export function App() {
  const { day, error, retry } = useDay();
  if (error) return <ErrorScreen message={error} onRetry={retry} />;
  if (!day) return <LoadingScreen />;
  return <Game day={day} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
