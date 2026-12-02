import { Hono } from 'hono';
import { ensureDailyPost, today } from '../core/game';
import { deps } from '../core/deps';

export const scheduler = new Hono();

/**
 * The midnight cron (devvit.json scheduler.tasks.daily-post). The day is always our own UTC date
 * string, never when the job happened to fire, so a late or repeated run posts the right day once.
 * Creating the post also freezes the day's rival (yesterday's best winning hand).
 */
scheduler.post('/daily-post', async (c) => {
  try {
    const post = await ensureDailyPost(deps, today(deps));
    console.log(`daily-post ${today(deps)}: ${post ? `${post.postId} created=${post.created}` : 'locked'}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error('daily-post failed', error);
    return c.json({ status: 'error' }, 500);
  }
});
