// The narrow slices of Redis and the Reddit API the game uses. The real `redis` from
// @devvit/web/server fits RedisLike as is; tests pass an in-memory fake (tests/unit/fakes.ts).

export type RedisLike = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: { nx?: boolean; expiration?: Date }): Promise<string>;
  del(...keys: string[]): Promise<void>;
  expire(key: string, seconds: number): Promise<void>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number>;
  zRange(
    key: string,
    start: number | string,
    stop: number | string,
    options?: { by: 'score' | 'lex' | 'rank'; reverse?: boolean },
  ): Promise<{ member: string; score: number }[]>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
  hSet(key: string, fieldValues: { [field: string]: string }): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
};

/** Everything the game asks of Reddit itself, wrapped so tests can record it. */
export type Platform = {
  /** Creates the day's post; returns its id (t3_...). */
  createDailyPost(input: { title: string; date: string; textFallback: string }): Promise<string>;
  /** The app's results thread: one stickied, distinguished comment on the post. Returns its id. */
  createThread(postId: string, text: string): Promise<string>;
  /** A reply under the results thread, from the user's account (explicit tap only). */
  replyAsUser(threadId: string, text: string): Promise<string>;
  setStreakFlair(username: string, text: string): Promise<void>;
};

export type Clock = () => Date;
