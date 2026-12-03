// Loads this post's day once. A failed load gives the themed message; `retry` tries again.
// Also owns the tutorial flag: the server's per-user flag when logged in, localStorage otherwise.
import { useCallback, useEffect, useState } from 'react';
import type { DayState } from '../shared/api';
import { api, FRIENDLY, isFail } from './api';

/** Where a logged-out player's "tutorial seen" flag lives. */
export const TUTORIAL_KEY = 'ukiyo:tutorial-done';

function localTutorialDone(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}

export type DayHook = {
  day: DayState | null;
  error: string | null;
  retry: () => void;
  /** True once the player finished or skipped the tutorial (it then only opens from "How to play"). */
  tutorialDone: boolean;
  /** Records that the tutorial was finished or skipped. */
  markTutorialDone: () => void;
};

export function useDay(): DayHook {
  const [day, setDay] = useState<DayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localDone, setLocalDone] = useState(localTutorialDone);

  const fetchDay = useCallback(() => {
    void api.state().then((s) => {
      if (isFail(s)) setError(FRIENDLY[s.code]);
      else setDay(s);
    });
  }, []);

  useEffect(fetchDay, [fetchDay]);

  const retry = useCallback(() => {
    setError(null);
    fetchDay();
  }, [fetchDay]);

  const markTutorialDone = useCallback(() => {
    setLocalDone(true);
    try {
      localStorage.setItem(TUTORIAL_KEY, '1');
    } catch (e) {
      console.error('ukiyo: could not save the tutorial flag locally', e);
    }
    if (day?.me.loggedIn) void api.tutorialDone();
  }, [day?.me.loggedIn]);

  const tutorialDone = localDone || (day?.me.tutorialDone ?? false);
  return { day, error, retry, tutorialDone, markTutorialDone };
}
