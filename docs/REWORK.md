# Rework (2026-12-02): pair draft, 3D duel, tutorial

This is the frozen contract for the rework. Build agents build against it and do not change it. A
needed change is reported to the orchestrator.

## Owner feedback this answers
- The draft becomes a pair draft. Each round shows two like-for-like options (two weapons, two
  shields, two heals, or two abilities). The chooser keeps one and the other side gets the other.
  You choose 2 cards and 1 ability, and the rival chooses the rest. Both hands still end with 4
  cards and 2 abilities. No pair has a clearly better option; the choice turns on wait turns,
  combos and plan.
- The duel looks and feels like the Kitchen Labs Ukiyo Duels app in mobile portrait. It has the 3D
  stage with animated fighters, thrown kunai, sword hits and a distinct effect for each card. There
  are no overlapping labels and nothing is cut off.
- The layout adapts to phone portrait, wide (desktop modal or landscape), and full screen, and uses
  the full height.
- New players get a quick, skippable, interactive tutorial.

## Draft (engine Give and Take, curated pairs)
- The draft uses the engine's `DraftState` with `kind: "give-take"` (`src/shared/engine/draft.ts`):
  - Seat `a` is you and seat `b` is the rival.
  - `giveTakeChooser`: you choose in rounds 1, 3 and 5; the rival chooses in rounds 2, 4 and 6.
  - Rounds 1-4 are cards and rounds 5-6 are abilities.
  - `applyDraftPick` and `draftHands` stay as they are. The engine itself is never edited.
- `src/shared/daily/pairs.ts` (new) exports:
  - `PAIR_TABLE`: the curated like-for-like pairs, balanced by simulation.
  - `dailyDraft(seed: string): DraftState`: builds the day's six pairs from the table. The same
    seed always gives the same pairs, and no card appears twice in one draft.
  - `rivalChoice(draft: DraftState): number`: the rival's pick in its rounds. It is deterministic
    and depends only on the draft state.
- `src/shared/daily/run.ts` changes:
  - `startRun(seed, fightSeed?, policy?)` no longer takes a rival hand. The rival's hand comes from
    the draft.
  - `pickCard(run, choice)` applies your pick, then the rival's next pick, if any.
  - `run.log.picks` holds only your 3 choices, each 0 or 1.
  - `currentPair(run): CardId[]` is the pair you choose from now, or `[]` once the draft is done.
  - `draftRows(run): DraftRow[]` lists all 6 rounds. It is open information: every pair is shown
    from the start.
    `type DraftRow = { round: number; chooser: 'you' | 'rival'; kind: 'card' | 'ability'; pair: [CardId, CardId]; taken: 0 | 1 | null }`.
    `taken` is the index the chooser kept, and `null` until that round is played.
  - `pickedHand(run): CardId[]` and `rivalHand(run): CardId[]` give each side's filled slots.
  - The fight fields (`you`, `rival`, `turn`, `outcomes`, `result`, `playTurn`) are unchanged.
- `Rival` becomes `{ fighter: FighterId }`, a look and a name only. The community-rival hand is
  removed, along with its Redis keys and code. The community side is the leaderboard and the
  shared comments.
- `PickRequest` keeps its shape: `round` is your pick index (0-2) and `choice` is 0 or 1.

## Tutorial
- `DayState.me.tutorialDone: boolean`.
- `POST /api/tutorial-done` with body `{}` returns `{ ok: true }`. It is stored per user in Redis.
- A logged-out player uses localStorage key `ukiyo:tutorial-done` instead.
- The tutorial shows on the first open, can be skipped at any step, and can be reopened with a "How
  to play" button.

## Layout
- `src/client/layout.ts` exports `useLayout()`, `layoutMode(width, height)` and
  `LayoutMode = 'phone' | 'compact' | 'wide'`. Views read it and never sniff the user agent.
- Amended 2026-12-02 (UI redesign, asked for by the orchestrator): `compact` was added for boxes
  that are neither a portrait phone nor big enough for side-by-side columns, such as Reddit's
  desktop pop-up at about 717x640. The modes, their edges and each screen's layout per mode are in
  `docs/UI-REDESIGN.md`.

## File ownership
- Rules agent:
  - `src/shared/daily/**`, `src/shared/api.ts`, `src/server/**`;
  - `src/client/useRun.ts`, `src/client/useDay.ts`, `src/client/api.ts`;
  - `tests/unit/**` and `tests/sim/**` for those files;
  - `docs/BALANCE.md`, and the draft and rival sections of `docs/DESIGN.md`;
  - minimal compile-only edits to `src/client/screens/Draft.tsx`, `Versus.tsx` and `Result.tsx`,
    which the UI wave rewrites later.
- Stage agent:
  - `src/client/stage/**` (new), `src/client/screens/Duel.tsx`, `src/client/playback.ts`;
  - `src/client/card/**`, `src/client/index.css`, `src/client/game.tsx`, `public/**`;
  - `vite.config.ts`, `package.json` dependencies;
  - `tests/e2e/**` for the duel.
- UI wave (after both): Draft, Versus, Result, Header, the tutorial and the splash.
