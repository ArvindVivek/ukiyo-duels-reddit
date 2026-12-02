// Daily and weekly tasks (PLAN 3.4): small goals that pay Coins, Pearls and Festival Points. A task
// counts only what a finished duel proves (its MatchState and its turns), so progress is never a
// guess. Pure and seeded: the same player on the same day always gets the same tasks.
import { rngShuffle, seededRng } from "../rng";
import { exchanges } from "../timeline";
import type { TurnOutcome } from "../turns";
import type { ModeId } from "../types";
import { DAILY_TASKS, WEEKLY_TASKS } from "./economy";
import { MODE_RULES } from "./modes";

export type TaskPeriod = "daily" | "weekly";

/** What a task counts, one finished duel at a time. */
export const TASK_METRICS = [
  "wins",
  "duels",
  "roadWins",
  "draftDuels",
  "damage",
  "crits",
  "blocks",
  "heals",
  "luckyRolls",
  "bothBow",
] as const;
export type TaskMetric = (typeof TASK_METRICS)[number];

/**
 * Metrics no task may use yet: nothing records a bow (cosmetics.ts BOW has no route and no
 * MatchState field), so a bow task could never be finished.
 */
export const UNTRACKED_METRICS: readonly TaskMetric[] = ["bothBow"];

/** server/metaTypes.ts Reward, narrowed to what a task pays. */
export interface TaskReward {
  coins?: number;
  pearls?: number;
  festivalPoints?: number;
}

export interface TaskTemplate {
  /** Stable id, e.g. "d-win-3": the period, the metric and the goal. */
  id: string;
  period: TaskPeriod;
  metric: TaskMetric;
  goal: number;
  reward: TaskReward;
}

/** The plain English a player reads, built from the metric and goal so a stored task always has words. */
export function taskText(metric: TaskMetric, goal: number): string {
  const n = (one: string, many: string) => (goal === 1 ? one : many.replace("#", String(goal)));
  switch (metric) {
    case "wins":
      return n("Win a duel", "Win # duels");
    case "duels":
      return n("Play a duel", "Play # duels");
    case "roadWins":
      return n("Win a Road Duel", "Win # Road Duels");
    case "draftDuels":
      return n("Play a draft duel (Pick of Three or Give and Take)", "Play # draft duels (Pick of Three or Give and Take)");
    case "damage":
      return `Deal ${goal} damage`;
    case "crits":
      return n("Land a critical hit", "Land # critical hits");
    case "blocks":
      return n("Block a whole hit", "Block a whole hit # times");
    case "heals":
      return `Heal ${goal} health`;
    case "luckyRolls":
      return n("Throw a Lucky Roll", "Throw # Lucky Rolls");
    case "bothBow":
      return n("Bow with your opponent after a duel", "Bow with your opponent after # duels");
  }
}

// Goals were set from 4,000 AI-vs-AI duels with random hands (2026-10-25): per duel a fighter deals
// about 24 damage, lands 0.7 crits, blocks 0.5 whole hits, heals 3.3 health and throws the Lucky
// Roll 0.22 times. Players can steer the last three (Defend, Heal and the Lucky Roll are moves
// everyone has), so the AI's rate is a floor. A daily task is about 5 duels' worth (one sitting);
// a weekly task about 25 (a few sittings).
// Rewards: the 3 dailies pay 30 Festival Points a day, the "plus tasks" in FESTIVAL_PASS's 160 a
// day; their Coins (~280 a day) are a fifth on top of a free player's ~1,400. Weekly tasks pay the
// Pearls: 5 × 8 = 40 a week, the tasks' share of FREE_PEARLS_PER_DAY beside the Road and the pass.
const DAILY_POINTS = 10;
const daily = (metric: TaskMetric, goal: number, coins: number): TaskTemplate => ({
  id: `d-${metric}-${goal}`,
  period: "daily",
  metric,
  goal,
  reward: { coins, festivalPoints: DAILY_POINTS },
});
const weekly = (metric: TaskMetric, goal: number, coins: number): TaskTemplate => ({
  id: `w-${metric}-${goal}`,
  period: "weekly",
  metric,
  goal,
  reward: { coins, pearls: 8 },
});

/** Coins run 80-100 by about how many duels a goal takes, so a reroll never trades down by much. */
export const DAILY_POOL: readonly TaskTemplate[] = [
  daily("wins", 3, 100),
  daily("duels", 5, 80),
  daily("roadWins", 2, 100),
  daily("draftDuels", 2, 80),
  daily("damage", 120, 100),
  daily("crits", 3, 100),
  daily("blocks", 3, 100),
  daily("heals", 15, 80),
  daily("luckyRolls", 3, 80),
];

/**
 * No draft task: a weekly task can't be rerolled, and the weekly set should be finishable from
 * Road Duels alone. Wins are 12, not 15, because a win takes two duels on average.
 */
export const WEEKLY_POOL: readonly TaskTemplate[] = [
  weekly("wins", 12, 300),
  weekly("duels", 25, 250),
  weekly("roadWins", 10, 300),
  weekly("damage", 600, 300),
  weekly("crits", 15, 300),
  weekly("blocks", 12, 300),
  weekly("heals", 75, 250),
  weekly("luckyRolls", 12, 250),
];

export const TASK_POOLS: Readonly<Record<TaskPeriod, readonly TaskTemplate[]>> = { daily: DAILY_POOL, weekly: WEEKLY_POOL };
export const TASK_COUNT: Readonly<Record<TaskPeriod, number>> = { daily: DAILY_TASKS.count, weekly: WEEKLY_TASKS.count };

/**
 * What claiming the last of a week's tasks adds on top of its own reward. Pilgrimage tickets are
 * stored now (ukiyo_duels.weeks.tickets) and spent once the mode exists (PLAN 4.1).
 */
export const WEEKLY_SET_REWARD = { pilgrimageTickets: WEEKLY_TASKS.pilgrimageTickets } as const;

/** "YYYY-MM-DD" of the UTC Monday that starts the week holding `ms`: when weekly tasks reset. */
export function utcWeekStart(ms: number): string {
  const d = new Date(ms);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMonday)).toISOString().slice(0, 10);
}

export function taskTemplate(id: string): TaskTemplate | null {
  return DAILY_POOL.find((t) => t.id === id) ?? WEEKLY_POOL.find((t) => t.id === id) ?? null;
}

/** A period's tasks for one player: TASK_COUNT[period] from its pool, by a stream keyed on the player and the period. */
export function tasksFor(userId: string, period: TaskPeriod, periodStart: string): TaskTemplate[] {
  return rngShuffle(seededRng(userId, "tasks", period, periodStart), TASK_POOLS[period]).slice(0, TASK_COUNT[period]);
}

/**
 * The task a daily reroll brings: one not already used today, keyed on how many rerolls came
 * before, so a retried reroll offers the same task. Null when the pool is spent.
 */
export function rerollFor(userId: string, day: string, used: readonly string[], rerolled: number): TaskTemplate | null {
  const left = DAILY_POOL.filter((t) => !used.includes(t.id));
  return rngShuffle(seededRng(userId, "tasks", "reroll", day, rerolled), left)[0] ?? null;
}

export interface DuelFacts {
  mode: ModeId;
  /** The player's seat, which is also their fighter id in the turns' events. */
  seat: string;
  won: boolean;
  /** FighterState.dealt at the end. */
  dealt: number;
  turns: readonly TurnOutcome[];
}

/** How far one finished duel moves each metric for one player. Bows are never counted (UNTRACKED_METRICS). */
export function duelMetrics(d: DuelFacts): Record<TaskMetric, number> {
  let crits = 0;
  let blocks = 0;
  let heals = 0;
  let luckyRolls = 0;
  for (const t of d.turns) {
    const ids = [d.seat, d.seat === "a" ? "b" : "a"];
    crits += exchanges(t.events, ids).filter((x) => x.attacker === d.seat && x.crit).length;
    for (const e of t.events) {
      // `guarded.by` names the DEFENDER: this player's guard stopped a blow dead.
      if (e.kind === "guarded" && e.by === d.seat) blocks++;
      else if (e.kind === "mend" && e.by === d.seat) heals += Math.max(0, e.amount);
      else if (e.kind === "luck" && e.by === d.seat) luckyRolls++;
    }
  }
  return {
    wins: d.won ? 1 : 0,
    duels: 1,
    roadWins: d.mode === "road" && d.won ? 1 : 0,
    draftDuels: MODE_RULES[d.mode].draft ? 1 : 0,
    damage: Math.max(0, d.dealt),
    crits,
    blocks,
    heals,
    luckyRolls,
    bothBow: 0,
  };
}
