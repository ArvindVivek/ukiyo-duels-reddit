import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { ensureDailyPost, today } from '../core/game';
import { deps } from '../core/deps';

export const triggers = new Hono();

/** Installing the app posts today's duel right away (idempotent: triggers may fire twice). */
triggers.post('/on-app-install', async (c) => {
  try {
    const post = await ensureDailyPost(deps, today(deps));
    return c.json<TriggerResponse>({ status: 'success', message: `daily post ${post?.postId ?? 'pending'}` }, 200);
  } catch (error) {
    console.error('install post failed', error);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create post' }, 400);
  }
});
