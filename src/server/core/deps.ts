import { redis } from '@devvit/web/server';
import type { Deps } from './game';
import { redditPlatform } from './platform';

/** The live wiring: Devvit Redis, the Reddit API and the wall clock. */
export const deps: Deps = { redis, platform: redditPlatform, now: () => new Date() };
