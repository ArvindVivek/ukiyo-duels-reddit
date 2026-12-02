// Loads this post's day once. A failed load gives the themed message; `retry` tries again.
import { useCallback, useEffect, useState } from 'react';
import type { DayState } from '../shared/api';
import { api, FRIENDLY, isFail } from './api';

export function useDay(): { day: DayState | null; error: string | null; retry: () => void } {
  const [day, setDay] = useState<DayState | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return { day, error, retry };
}
