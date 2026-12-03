# Design decisions

Decisions made while porting, with the reason for each. Balance numbers are in `BALANCE.md`.

## The day

- **Day N is the UTC date**, Day 1 = 2026-12-01, seed `ukiyo-daily:<YYYY-MM-DD>`. UTC means one
  board per day worldwide and a cron at 00:00 that matches it.
- **Unfair days reroll** to `ukiyo-daily:<date>:r<k>` from a committed table
  (`src/shared/daily/rerolls.ts`). The sim fails if the table drifts from the engine. The engine
  itself is never re-tuned.
- **The draft is six like-for-like pairs** (`src/shared/daily/pairs.ts`, the engine's Give and
  Take draft): 4 card pairs (at least two of weapons, never two shield or two heal pairs, which
  the sim found stall), then 2 ability pairs, all shown from the
  start. You choose in rounds 1, 3 and 5, the rival in 2, 4 and 6; the chooser keeps one card and
  the other side gets the other. Pairs come from a fixed table where the sim found neither option
  clearly better (at most 4 points of win rate), so each pick is about wait, combos and what you
  hand the rival. Cards play at the tournament kit's level 6 (Gilded), so every card shows its
  full effect from the first day.

## The rival

- **Today's rival** is one of the 8 portraits, chosen by seed: a look and a name. Its hand is the
  cards it kept in its rounds plus the ones you passed it. It picks with the engine's auto-pick
  (`rivalChoice`) and plays with the engine's `chooseAction` at temperature 2.5 and no lookahead,
  which the sim found leaves a typical player a little ahead. The community side is the
  leaderboard and the shared comments; there is no community-drafted rival.

## Trust

- **The server is authoritative.** Every pick and turn is posted with its index. The server replays
  the stored log with the same shared rules, applies the move and returns the new log plus the
  rival's move. The client runs the same rules locally for instant feedback and, on any mismatch,
  rebuilds from the server's log. The dice come from `<seed>:fight` and the turn number, so a run
  cannot be re-rolled by refreshing.
- **One ranked try per user per day.** It is enforced by the run key; a finished run reopens on its
  result.
- **Logged-out players** play the same day on the client, unsaved, with a random fight seed, and
  see "Log in to save your score" (`showLoginPrompt`). **Practice rematch** uses a random seed for
  both the draft and the fight and is never posted.

## Score

`win = 1000 + 40 × health left + 25 × turns under 20`; `loss = 10 × damage dealt`. Any win beats any
loss. A faster, cleaner win beats a slower one, and a close loss still ranks above a blowout. The
result screen lists each part in words ("14 health left × 40"), not as a formula.

## Screens

- **Splash (inline post, about 512px):** tap only, no scroll. It shows today's rival, the
  player's streak, players today and one button. Once played, it shows the score and rank.
- **Draft:** 2 large cards, tap to read, then "Take X"; the rival's last pick is named. A 6-slot
  tray shows the hand filling up.
- **Versus:** both hands, tap any card to read it.
- **Duel:** the rival's panel on top and yours at the bottom, with your 4 moves plus 6 cards. Tap
  to lift, tap again (or Play) to play. Playback follows the engine's `planTurn` beats at 0.7×
  their TV timing, with floating numbers, shakes and the verdict word; Skip jumps to the end.
- **Result:** the score ticks up, with rank, streak, "How you scored", today's top 10, "Share to
  comments" (with the exact text it will post) and Practice rematch.
- Card sizes are fluid (`clamp` on vw and dvh) so the duel fits from 360×640 to desktop. The
  Playwright specs fail if anything spills past the screen.
- **Look:** the web game's night-market palette and fonts (Lilita One, Fredoka, bundled), lucide
  icons, no emojis and no Reddit or Snoo theming. Errors show a themed "The lanterns flickered"
  screen with a retry; details go to the console only.

## Daily post

The cron `0 0 * * *` calls `/internal/scheduler/daily-post`, install posts today, and a moderator
menu item "Post today's duel" posts today's duel. All three are idempotent through a per-day lock,
so a day never gets two posts.
