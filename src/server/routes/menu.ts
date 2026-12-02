import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { ensureDailyPost, today } from '../core/game';
import { deps } from '../core/deps';

export const menu = new Hono();

/** Moderator menu "Post today's duel": the same idempotent job the midnight cron runs. */
menu.post('/post-today', async (c) => {
  try {
    const post = await ensureDailyPost(deps, today(deps));
    if (!post) return c.json<UiResponse>({ showToast: 'Today\'s duel is being posted. Try again in a minute.' }, 200);
    const url = `https://reddit.com/r/${context.subredditName}/comments/${post.postId.replace(/^t3_/, '')}`;
    return c.json<UiResponse>(
      post.created ? { navigateTo: url } : { showToast: 'Today\'s duel is already posted.', navigateTo: url },
      200,
    );
  } catch (error) {
    console.error('post-today failed', error);
    return c.json<UiResponse>({ showToast: 'Could not post today\'s duel. Try again soon.' }, 400);
  }
});
