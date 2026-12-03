# Ukiyo Duels: Daily Duel

A daily card duel that lives inside a Reddit post. Every day at 00:00 UTC a new post goes up with
one rival. Everyone in the subreddit splits the same six pairs of cards with that rival (keep one,
the rival gets the other), then duels it once for a score. The best scores land on the day's top 10.

## What it is: a port

Ukiyo Duels is a web card-duel game (Kitchen Labs). This app ports it to Reddit as a Devvit Web
game.

**Kept as is:**

- The engine: turns, cards, abilities, dice, the rival AI and the draft. It is vendored unedited in
  `src/shared/engine`, with no balance changes.
- The card art and fighter portraits.
- The card face design (`src/client/card`).

**Rebuilt for Reddit:**

- A daily mode (`src/shared/daily`). Each UTC day has its own seed and six like-for-like pairs
  from a sim-balanced table, split by the engine's Give and Take draft. The rival is one of the 8
  fighters; it drafts and plays with the engine AI. A replayable run log lets the server re-check
  every move.
- An authoritative Devvit server (`src/server`). It handles the draft, the duel, scoring, the board,
  streaks, the streak flair, "Share to comments" and the daily post (cron, install, and a moderator
  menu item).
- A phone-first React client: splash (the inline post), then draft, versus, duel and result. It
  fits 360×640 and up with no page scroll.
- A balance sim (`npm run sim`, results in `docs/BALANCE.md`). It rerolls days where a typical
  player would win less than 25% or more than 85% of the time, and it checks that no pair has a
  clearly better card.

Design decisions are in `docs/DESIGN.md`.

## Rules in one breath

Draft 4 cards and 2 abilities from six pairs: you keep one card of pairs 1, 3 and 5 and pass the
other to the rival; the rival does the same with pairs 2, 4 and 6. Then duel turn by turn: you and the rival
pick a move at the same time. The fight ends at a knockout or after 20 turns. A win scores
1000 + 40 per health left + 25 per turn under 20. A loss scores 10 per damage dealt. You get one
scored try per day; practice rematches are free and unscored.

## Run it

Node 24 or newer.

```
npm install
npm run dev          # devvit playtest on r/ukiyo_duels_dev (builds client and server in watch mode)
```

Gate:

```
npm run test:types   # tsc --build
npm run lint
npm run test:unit    # vitest: rules, server (with fakes), playback
npm run build
npm run sim          # daily balance sim (about 3 min; SIM_PAIR_N=1500 for a quick look)
npm run test:e2e     # build, then Playwright against a mocked API at 3 screen sizes
```

`E2E_SHOTS=<dir> npm run test:e2e` also saves screenshots of every screen.

## Data

The app stores only what the game needs, in the app's own Redis:

- Each ranked run's log (picks and moves): `run:<date>:<userId>`.
- The day's board entry (username, hand, result, score): `entry:<date>`, `board:<date>`.
- A streak record per user: `user:<userId>`.

Per-user day data expires after 30 days, following Reddit's guidance to delete user data within 30
days. Streak records expire 35 days after the user last played. The day record (rival and post id)
also expires after 35 days. Old daily posts stay playable for 30 days.

There are no outside network calls, no AI and no analytics. The only thing the app writes to Reddit
is:

- the daily post;
- a comment, posted as the player and only when they tap "Share to comments";
- a user flair, "N-day streak", set where the subreddit allows it (if it fails, the game skips it).
