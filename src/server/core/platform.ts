// The real Platform: Reddit API calls through @devvit/web/server.
import { context, reddit } from '@devvit/web/server';
import type { Platform } from './ports';

const isT1 = (id: string): id is `t1_${string}` => id.startsWith('t1_');
const isT3 = (id: string): id is `t3_${string}` => id.startsWith('t3_');

function subreddit(): string {
  const name = context.subredditName;
  if (!name) throw new Error('no subreddit in context');
  return name;
}

export const redditPlatform: Platform = {
  async createDailyPost({ title, date, textFallback }) {
    const post = await reddit.submitCustomPost({
      subredditName: subreddit(),
      title,
      entry: 'default',
      postData: { date },
      textFallback: { text: textFallback },
    });
    return post.id;
  },

  async createThread(postId, text) {
    if (!isT3(postId)) throw new Error(`not a post id: ${postId}`);
    const comment = await reddit.submitComment({ id: postId, text, runAs: 'APP' });
    await comment.distinguish(true);
    return comment.id;
  },

  async replyAsUser(threadId, text) {
    if (!isT1(threadId)) throw new Error(`not a comment id: ${threadId}`);
    const comment = await reddit.submitComment({ id: threadId, text, runAs: 'USER' });
    return comment.id;
  },

  async setStreakFlair(username, text) {
    await reddit.setUserFlair({ subredditName: subreddit(), username, text, backgroundColor: '#b97a12', textColor: 'light' });
  },
};
