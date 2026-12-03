# Balance (daily layer)

Written by `SIM_WRITE=1 npm run sim` (tests/sim/daily.sim.ts). The vendored engine's numbers are
never changed; only the pairs in `src/shared/daily/pairs.ts`, the knobs in
`src/shared/daily/tuning.ts` and the reroll table in `src/shared/daily/rerolls.ts` are tuned here.

## The draft

Each day shows six pairs, every one open from the start: four card pairs and then two ability
pairs. At least two card pairs are weapons, and a day never has two shield or two heal pairs: a
like-for-like split gives the rival the same guard and heal you get, and days with two of those
stalled (median 11 turns, 30% of fights at the 20-turn cap, against a median of 7 now). A pair is always like for like: two weapons, two shields, two
heals or two abilities. You choose in rounds 1, 3 and 5 and the rival in rounds 2, 4 and 6. The
chooser keeps one card and the other side gets the other, so every pair is split and both hands end
with four cards and two abilities.

## What other draft games taught us

We read how Clash Royale's Draft Challenge and "I cut, you choose" games handle a pick-one-of-two
draft:

- Clash Royale's Draft Challenge works the same way: two cards per round, you keep one and your
  opponent gets the other. Its pairs are drawn at random from all cards, and Supercell does not
  publish any balancing of the pairs. Player guides describe the result: some rounds have an
  obvious pick, and the advice is to take the stronger card and deny the opponent.
- The tips players share for that mode are the levers that make a pair a real choice: a cheap,
  quick card against a big, slow one; a plain card against one with a side effect; what fits your
  deck; and what the other card does for your opponent.
- "I cut, you choose" is fair because the split has to be close enough that either half is
  acceptable. A pair works the same way: if one card is plainly better, the round is not a choice.

So here: pairs are fixed, not random, and like for like, so every round asks one question
(this weapon or that weapon). Each pair trades size against wait (block 5 and rest 1 against block
8 and rest 4), or a plain card against a perk. Every pair is measured, not judged by price: the
pair check below plays both options in the same fights and keeps a pair only when the gap is at
most 4 points. Denial is built in, because the card you pass goes to the
rival; the auto-pick counts that, and so does the rival's own pick.

## Method

- (1) Pairs. For each pair, 6000 fights per option. Each fight takes a day's draft, puts the
  pair in a round of its kind (or in place of a card round when the day has none), splits the
  other rounds at random or by the engine's auto-pick, and picks the player's skill
  (temperature 1.5, 2.5, 4), the rival's skill (the same) and the rival's lookahead
  (0 or 0.6) at random. Each fight is played twice with the same dice, once with the
  chooser keeping each card. The number is the chooser's win-rate gain from the first card over
  the second, in points. The table was built by measuring all 550 like-for-like pairs (1,500
  fights per option, then 6,000 for every ability pair and the shield and heal pairs within 4
  points, in this day mix),
  dropping pairs a player would see through at a glance (two identical cards, or one card at least
  as good in every number, such as Oak Shield over Straw Hat), then choosing pairs so no card is
  in two and the gaps stay smallest.
- (2) Seat. Over 365 days both seats draft by the same rule, then the two hands fight both
  ways round, 20 fights each. The number is how often the first chooser's hand wins.
- (3) Days. 365 day seeds from 2026-12-01. Each day 40 typical players draft with
  the engine's auto-pick (the dearer card for them, minus what it leaves the rival) and fight with
  the engine policy at temperature 2.5 (no lookahead), each with their own move noise.
  The rival picks with the same auto-pick from its own seat. The dice and the rival's moves are
  the day's own (seeded), exactly as in the live game. A day that leaves a typical player outside
  25% to 85% rerolls its seed to `ukiyo-daily:<date>:r<k>` (the
  committed table; the sim fails if it drifts). Random pickers take either card at random.
- (4), (5): fight length and scores over the typical players' runs.

## Results

```
knobs: rival temperature 2.5, lookahead 0; typical player temperature 2.5; 40 players per day
(1) pairs: 24 checked at 6000 fights per option; worst ricesack/bambooguard +3.0 points (limit 4)
(2) first chooser wins: 49% when both seats auto-pick, 50% when both pick at random
(3) typical player vs the rival, 365 days: mean 52%, min 25%, max 85%; days rerolled 74
    random picker vs the rival: mean 52%, min 13%, max 98%
(4) turns per duel: median 7, p90 14 (cap 20)
(5) scores: wins p10 1365, median 1590, p90 1960, max 2425; losses median 230, max 1050
```

### The pairs

The gap is the chooser's win-rate change, in points, from taking the first card over the second.

| Kind | Pair | Gap | The trade-off |
| --- | --- | --- | --- |
| weapon | bow or katana | +2.0 | A 5 that rests 3 and boosts your next hit on a crit, or a 6 that rests 5 and strikes twice. |
| weapon | tanto or sickle | -1.4 | A quick 4 that strikes twice, or a 4 that rests longer but heals you on a hit. |
| weapon | naginata or viperfang | +1.0 | A 5 through 1 guard that crits on a 5, or a 4 that poisons and heals you. |
| weapon | kanabo or dagger | +0.4 | A slow 6 that poisons on a hit, or a quick 5 that crits on a 5. |
| weapon | spear or crossbow | -0.9 | A 6 through 2 guard that rests 4, or a 7 through 1 guard that rests 5. |
| weapon | sword or leechblade | +0.5 | A plain 6 that rests 4, or a 4 that rests 3 and heals you 2 on a hit. |
| weapon | frostblade or whip | +0.3 | Two quick 4s: one slows their weapons and ignores guard, one poisons and lashes twice. |
| shield | doorplank or armor | -0.1 | Block 9, or block 7 with a bigger next hit that hurts the attacker. |
| shield | gauntlets or strawhat | -0.4 | Both rest 1: block 4 with a much bigger next hit, or block 5. |
| shield | ironshield or crate | -1.5 | Block 5, rest 3 and hurt the attacker 2, or block 8 and rest 4. |
| shield | helmet or greatshield | -1.7 | Block 8 with a bigger next hit, or block 9. |
| shield | ricesack or bambooguard | +3.0 | Block 8 and rest 4, or block 5 and rest 1. |
| shield | buckler or spikeshield | +1.2 | Block 6 and make their weapon rest longer, or block 4 sooner with a big next hit. |
| mend | greentea or medbox | -1.0 | Heal 5 and rest 1, or heal 8, block 2 and rest 3. |
| mend | herbs or ginseng | -1.3 | Heal 5 and rest 2, or heal 6 and rest 4; both clear poison. |
| mend | peach or honeypot | -0.9 | Heal 5 and rest 1, or heal 7 and rest 3; both clear poison. |
| mend | dango or misosoup | +0.9 | Heal 4 plus 1 a turn for 4 turns, or heal 5 and clear poison. |
| mend | salve or onsenegg | -0.6 | Heal 4 plus 1 a turn for 3 turns, or heal 4 and block 4. |
| mend | sake or gingertea | -1.8 | Heal 3 plus 1 a turn for 6 turns, or a small heal that blocks 3 and clears poison. |
| mend | noodles or lotustea | +2.8 | Heal 6, clear poison and rest 4, or heal 4 plus 1 a turn for 4 turns. |
| ability | secondwind or firecracker | -2.4 | Ready every card and heal 3, or deal 5 right now through any guard. |
| ability | luckydie or smokebomb | +2.1 | A Lucky Roll rolled twice, or every hit on you misses this turn and your cards ready sooner. |
| ability | whetstone or luckycharm | -1.2 | A big hit now, or survive one blow that would finish you. |
| ability | warhorn or hexdoll | -0.1 | Hit 1 harder all fight, or their hits land 3 less for 2 turns. |

### Typical player's win rate per day (days per bucket)

| Win rate | Days |
| --- | --- |
| 0-9% | 0 |
| 10-19% | 0 |
| 20-29% | 21 |
| 30-39% | 69 |
| 40-49% | 75 |
| 50-59% | 72 |
| 60-69% | 56 |
| 70-79% | 43 |
| 80-89% | 29 |
| 90-100% | 0 |

### Random picker's win rate per day

| Win rate | Days |
| --- | --- |
| 0-9% | 0 |
| 10-19% | 4 |
| 20-29% | 26 |
| 30-39% | 51 |
| 40-49% | 75 |
| 50-59% | 86 |
| 60-69% | 72 |
| 70-79% | 38 |
| 80-89% | 9 |
| 90-100% | 4 |
