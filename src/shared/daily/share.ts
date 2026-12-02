// The one-line result players can share, and the post's title. Plain words, no emoji.
import { dayNumber } from './day';
import type { Rival } from './rival';
import { fighterName } from './rival';
import type { RunResult } from './run';
import { formatScore } from './score';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function rivalTitle(rival: Rival): string {
  return `the ${fighterName(rival.fighter)}`;
}

export function shareText(rival: Rival, r: RunResult, score: number, date: string): string {
  const who = rivalTitle(rival);
  const line = r.won
    ? `Beat ${who} in ${plural(r.turns, 'turn')} with ${r.hpLeft} health left.`
    : `Lost to ${who} after dealing ${r.dealt} damage.`;
  return `${line} Score ${formatScore(score)}. Day ${dayNumber(date)}`;
}

export function postTitle(rival: Rival, date: string): string {
  const by = rival.author ? `, drafted by u/${rival.author}` : '';
  return `Ukiyo Duels, Day ${dayNumber(date)}: can you beat ${rivalTitle(rival)}${by}?`;
}
