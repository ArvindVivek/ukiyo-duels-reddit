# Balance (daily layer)

Written by `SIM_WRITE=1 npm run sim` (tests/sim/daily.sim.ts). The vendored engine's numbers are
never changed; only the knobs in `src/shared/daily/tuning.ts` and the reroll table in
`src/shared/daily/rerolls.ts` are tuned here.

## Method

- 365 day seeds from 2026-12-01. For every day and rival, 40 typical players draft
  with the engine's auto-pick and fight with the engine policy at temperature 2.5 (no
  lookahead), each with their own move noise. The dice and the rival's moves are the day's own
  (seeded), exactly as in the live game.
- (a) House rival: the auto-drafted seat-b hand. A day whose house rival leaves a typical player
  outside 25% to 85% rerolls its seed to
  `ukiyo-daily:<date>:r<k>` (the committed table; the sim fails if it drifts).
- (b) Community rival: each day 50 drafted runs (60% auto-pick, 40% a random card of the
  three) fight that day's rival. The next day tries their winning hands best-first (up to
  5) and crowns the first one that is fair on the new day, else the house
  hand. This is the live rollover rule, chained over the whole year.
- (c), (d): fight length and scores over every simulated run.

## Results

```
knobs: rival temperature 2.5, lookahead 0; typical player temperature 2.5; 40 players per day and rival
(a) house rival, 365 days: mean 55%, min 25%, max 85%; days rerolled 125
(b) community rival, 347 days: mean 56%, min 25%, max 85%; best hand passed over as unfair 84, fell back to the house hand 17
(c) turns per duel: median 7, p90 17 (cap 20)
(d) scores: wins p10 1375, median 1640, p90 2015, max 2560; losses median 240, max 1090
```

The community rival is fair by construction (the rollover checks it with the same measure), so its
min and max sit inside the band; its mean is the number to watch.

### Typical player's win rate per day vs the house rival (days per bucket)

| Win rate | Days |
| --- | --- |
| 0-9% | 0 |
| 10-19% | 0 |
| 20-29% | 18 |
| 30-39% | 57 |
| 40-49% | 75 |
| 50-59% | 64 |
| 60-69% | 56 |
| 70-79% | 56 |
| 80-89% | 39 |
| 90-100% | 0 |

### Typical player's win rate per day vs the community rival

| Win rate | Days |
| --- | --- |
| 0-9% | 0 |
| 10-19% | 0 |
| 20-29% | 20 |
| 30-39% | 52 |
| 40-49% | 56 |
| 50-59% | 51 |
| 60-69% | 61 |
| 70-79% | 71 |
| 80-89% | 36 |
| 90-100% | 0 |
