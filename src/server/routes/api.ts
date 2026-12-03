import { Hono, type Context } from 'hono';
import { context, reddit } from '@devvit/web/server';
import type { ApiError, OkResponse, PickResponse, ShareResponse, TurnResponse } from '../../shared/api';
import { isDate } from '../../shared/daily/day';
import { deps } from '../core/deps';
import { loadState, markTutorialDone, pick, playableDate, share, today, turn, type Viewer } from '../core/game';

export const api = new Hono();

async function viewer(): Promise<Viewer> {
  const userId = context.userId;
  if (!userId) return null;
  const username = context.username ?? (await reddit.getCurrentUsername()) ?? 'player';
  return { userId, username };
}

/** The day this post plays: its postData date, else today (posts made outside the daily job). */
function postDate(): string {
  const d = (context.postData as { date?: unknown } | undefined)?.date;
  return isDate(d) && playableDate(deps, d) ? d : today(deps);
}

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b: unknown = await c.req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function reply(c: Context, r: PickResponse | TurnResponse | ShareResponse | OkResponse | ApiError) {
  if (r.ok) return c.json(r, 200);
  console.error(`api ${c.req.path}: ${r.error}`);
  const status = r.code === 'login' ? 401 : r.code === 'conflict' ? 409 : r.code === 'server' ? 500 : 400;
  // Users see the themed message the client picks for the code; details stay in the log.
  return c.json<ApiError>(r.code === 'server' ? { ...r, error: 'server error' } : r, status);
}

function crash(c: Context, e: unknown) {
  console.error(`api ${c.req.path} failed`, e);
  return c.json<ApiError>({ ok: false, code: 'server', error: 'server error' }, 500);
}

api.get('/state', async (c) => {
  try {
    return c.json(await loadState(deps, postDate(), await viewer()));
  } catch (e) {
    return crash(c, e);
  }
});

api.post('/pick', async (c) => {
  try {
    return reply(c, await pick(deps, await viewer(), await body(c)));
  } catch (e) {
    return crash(c, e);
  }
});

api.post('/turn', async (c) => {
  try {
    return reply(c, await turn(deps, await viewer(), await body(c)));
  } catch (e) {
    return crash(c, e);
  }
});

api.post('/tutorial-done', async (c) => {
  try {
    return reply(c, await markTutorialDone(deps, await viewer()));
  } catch (e) {
    return crash(c, e);
  }
});

api.post('/share', async (c) => {
  try {
    return reply(c, await share(deps, await viewer(), await body(c), context.postId ?? null));
  } catch (e) {
    return crash(c, e);
  }
});
