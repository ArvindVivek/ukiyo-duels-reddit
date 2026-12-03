// The /api client. Every failure is logged to the console with its details; callers get a typed
// error code and show the player a themed line (FRIENDLY), never the raw message.
import type {
  ApiError,
  DayState,
  OkResponse,
  PickRequest,
  PickResponse,
  ShareRequest,
  ShareResponse,
  TurnRequest,
  TurnResponse,
} from '../shared/api';

export type Fail = { ok: false; code: ApiError['code'] | 'network' };

export const FRIENDLY: Record<Fail['code'], string> = {
  login: 'Log in to save your score.',
  bad: 'That move did not go through. Try again.',
  conflict: 'Your run moved on in another window. Picking up where it is.',
  done: 'You have already played today.',
  server: 'The dojo is busy. Try again in a moment.',
  network: 'Could not reach the dojo. Check your connection and try again.',
};

async function call<T>(path: string, init?: RequestInit): Promise<T | Fail> {
  try {
    const res = await fetch(path, init);
    const body: unknown = await res.json().catch(() => null);
    if (body && typeof body === 'object' && (body as { ok?: unknown }).ok === false) {
      const err = body as ApiError;
      console.error(`ukiyo api ${path} ${res.status}: ${err.error}`);
      return { ok: false, code: err.code };
    }
    if (!res.ok || !body) {
      console.error(`ukiyo api ${path} failed with ${res.status}`);
      return { ok: false, code: 'server' };
    }
    return body as T;
  } catch (e) {
    console.error(`ukiyo api ${path} network error`, e);
    return { ok: false, code: 'network' };
  }
}

const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const isFail = (r: unknown): r is Fail => !!r && typeof r === 'object' && (r as { ok?: unknown }).ok === false;

export const api = {
  state: () => call<DayState>('/api/state'),
  pick: (req: PickRequest) => post<PickResponse>('/api/pick', req),
  turn: (req: TurnRequest) => post<TurnResponse>('/api/turn', req),
  share: (req: ShareRequest) => post<ShareResponse>('/api/share', req),
  tutorialDone: () => post<OkResponse>('/api/tutorial-done', {}),
};
