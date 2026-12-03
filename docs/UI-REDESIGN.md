# UI redesign (2026-12-02): layouts that fit every box Reddit gives us

The owner played v0.0.2 inside Reddit's desktop pop-up, whose game area is about 717x640. Nothing
had been tested there: the draft and the duel used the side-by-side "wide" layout in a box too small
for it, the duel's top strip mixed health with the rival's cards, and the tutorial could stall. This
is the plan the rebuild follows. It amends the Layout section of `docs/REWORK.md`.

## The layout model (`src/client/layout.ts`)

Three modes, chosen from the box's width and height, never from the user agent:

| mode      | when                                         | idea                                              |
|-----------|----------------------------------------------|---------------------------------------------------|
| `phone`   | under 700 wide and portrait                  | one stacked column, at most 560 wide              |
| `wide`    | at least 1000 wide and 600 tall              | room for side-by-side columns                     |
| `compact` | everything else                              | one column that uses the full width, short rows   |

`compact` is the Reddit desktop pop-up (717x640), a tablet held upright (768x1024), a phone on its
side (844x390) and any squashed window. `layoutMode(width, height)` is a pure function with a unit
test; `useLayout()` wraps it. Every screen sets `data-layout` and the CSS keys off it.

Sizes checked: 390x844 and 360x640 (phone), 717x640 (compact), 1280x800 and 1920x1080 (wide).

## The duel (mirrors Kitchen Labs Ukiyo Duels)

Four bands, top to bottom, that never overlap. The 3D stage runs full bleed behind them.

```
phone 390x844                              compact 717x640 / wide 1280x800
+--------------------------------------+   +------------------------------------------------------------+
| (o) You          TURN   The Ronin (o)|   | (o) You                   TURN                The Ronin (o) |
|     [#### 25/25]  3/20  [25/25 ####] |   |     [######## 25 / 25]    3/20    [25 / 25 ########]        |
|            Their cards [][][][] [][] |   |                                 Their cards [][][][] [][]   |
|                                      |   |                                                            |
|            the stage window          |   |                     the stage window                       |
|     (played cards, numbers, titles)  |   |                                                            |
|                                      |   | +--------------------------------------------------------+ |
| +----------------------------------+ |   | | Katana [6 damage] [Then waits 3 turns]        [ Play ] | |
| | Katana [6 damage]        [ Play ]| |   | | On a die roll of 5 or 6: 10 damage.                    | |
| | [Then waits 3 turns]             | |   | | Bonus: ...                                             | |
| | On a die roll of 5 or 6: 10...   | |   | +--------------------------------------------------------+ |
| +----------------------------------+ |   | [card][card][card][card] [abil][abil]   [Attack][Defend]   |
| [ card ][ card ][ card ][ card ]     |   |                                         [Heal  ][Lucky ]   |
| [abil][abil]  [Attack 2][Defend 1]   |   +------------------------------------------------------------+
|               [Heal 1  ][LuckyRoll]  |
+--------------------------------------+
```

1. **Health (top row).** You on the left in blue, the rival on the right in red: a portrait, the
   name, and a thick bar with the number on it. The turn count sits between them ("3/20": the duel
   ends after 20 turns). Nothing else is in this row. It stays at full strength all turn long: in a
   cinematic beat only the two hands dim, because the bars are what a hit is read on.
2. **Their cards (second row).** The rival's six cards hang under the rival's bar, on the right, in
   their own plate labeled "Their cards". Tap one to read it. Your hand is at the bottom of the
   screen, so the two hands can never be confused.
3. **The stage window.** Played cards, floating numbers, dice and big titles live only here. The two
   rolls sit side by side in the middle; on a phone they stack (theirs above, yours below) so they
   never cover the two played cards at the window's corners.
4. **The action bar.** One plate above your hand that always says what is going on and holds the one
   main button, always in the same place:
   - nothing picked: "Your turn", a one-line hint, and a dashed, disabled "Pick a move";
   - a card picked: its name, its numbers as chips, what else it does, and a green **Play**;
   - a card that cannot be played: why ("Ready in 2 turns") and a disabled "Not ready";
   - one of their cards picked: the same read-out with the name in the rival's red, a red edge on
     the plate, and a disabled button that says "Their card";
   - a turn playing: the caption, and **Skip**;
   - the last turn: its caption stays up, the hands stay dimmed, and the result takes over from
     there. The bar never goes back to "Your turn" in a duel that is over.
   The bar never changes height, so the stage (and its camera) never jumps when a card is tapped.
   Each layout reserves the height of its longest read-out: 112 px on a phone (four rows beside the
   button; the Bonus line is left to the draft and versus screens), 104 px in compact (the longest
   bonus wraps to a second line at 717 wide), 88 px in wide (every line fits unwrapped).
5. **Your hand (bottom).** The four cards are the big thing. The two abilities and the four moves
   that are always yours (Attack, Defend, Heal, Lucky Roll, as chips two by two) sit under them on a
   phone and beside them everywhere else. Tap once to read, tap again or press Play to play. A move
   chip always shows its icon, its name on one line and its number with a clear gap between them.

Every tap target is at least 44 px and none sits under another element (checked by a spec).

## The draft

- **phone**: unchanged stack (their hand, the six-round strip, this round's pair, your hand).
- **compact**: the round strip runs across the top, the pair fills the middle with each option laid
  out card-left and words-right, and both hands share one row at the bottom (you left in blue, the
  rival right in red). No side column.
- **wide**: unchanged (round list in a left column, the board on the right).

```
compact 717x640
UKIYO DUELS . DAY 7 . DEC 7                          [4-day streak] [? How to play]
[You 1 ..] [Ronin 2 ..] [You 3 ..] [Ronin 4 ..] [You 5 ..] [Ronin 6 ..]
+------------------------------------------------------------------------------+
|                        Round 1 of 6  [Cards]                                 |
|          Your pick 1 of 3. Keep one, the Ronin gets the other.               |
| +------------------------------------+ +-----------------------------------+ |
| | [card]  Rice Sack                  | | [card]  Bamboo Guard              | |
| |         [Blocks 8] [Waits 4 turns] | |         [Blocks 5] [Waits 1 turn] | |
| |         what else it does          | |         what else it does         | |
| +------------------------------------+ +-----------------------------------+ |
|                    [      Tap a card to choose      ]                        |
+------------------------------------------------------------------------------+
[You  Your hand  [][][][] [][]]            [[][][][] [][]  The Ronin  (o)]
```

## Versus

- **phone**: unchanged.
- **compact**: one column: the rival in one short row (portrait, name, one line), then their hand
  and your hand as two rows of six sized from the height left, the reading panel, and Start.
- **wide**: unchanged (rival left, hands right).

The reading panel under the hands keeps one height in every layout (112 px phone, 92 px compact,
104 px wide: the longest read-out of each), so the cards and Start never shift when a card is
tapped. Compact reads at 14 to 15 px, the size of the draft's words in the same box.

## Result

- **phone**: unchanged, except on a short phone (under 700 px tall, such as 360x640): the portrait
  sits beside the verdict and the one-line scoring note steps aside, so the whole score breakdown
  shows down to Total instead of scrolling inside its box.
- **compact** and **wide**: verdict and score on the left, the breakdown or the board on the right,
  the buttons side by side. Compact uses tighter padding and a smaller portrait.

## How to play

Four short steps: the draft, the moves and the wait, one turn (health), and how a win scores.

- **Next always works.** On the two steps you can try for yourself (keep a card; play Attack), a
  line above the button says so ("Tap a card to keep it, or press Next."). Pressing Next there does
  the step for you, shows what happened, and moves on by itself after about three seconds (a bar
  fills across the button meanwhile). Pressing Next again moves on at once. Doing the step by hand
  never moves on by itself: you read, then press Next. Nothing is ever disabled.
- The sheet is fully opaque: it takes over the screen, and nothing behind it shows through.
- Step 3's stage shows a loading ring until the 3D stage is in. A stage that never loads cannot
  hold the step: after six seconds the turn goes on without it, and a turn the stage never
  finishes is landed by a timer.
- Skip stays on every step.
- On a short screen (under 700 px tall: 360x640, the 717x640 pop-up) the type and the cards step
  down so every step fits without scrolling.

## Press and hover feedback

Every control answers a press (it sinks or shrinks) and, with a mouse, a hover (it brightens or
lifts). A disabled button is dashed or gray and never looks like the live one.

## Specs

- A `popup` Playwright project at 717x640; the fit and overlap specs also run at that size.
- A unit test for `layoutMode` (the real sizes and the exact edges between modes).
- A tap-target spec for the duel at 360x640, 390x844, 717x640, 1280x800 and 1920x1080: every button
  at least 44 px, none overlapping another, each one the topmost element at its own center, each
  move's name inside its chip and clear of its number, and the stage window the same height
  whichever card, move or rival card is being read.
- The last turn of a duel plays out on the stage before the result shows, the health portraits
  never blink back to their placeholder when a hit lands, the rolls never cover a played card, and
  the action bar never offers a move after the knockout.
- Versus at all five sizes: reading any of the twelve cards moves neither row of cards, the panel
  nor Start. Result at all five sizes, win and loss: the score breakdown shows whole, Total in view.
- A tutorial spec that presses only Next from the first step to the last, one that checks every
  step is laid out without scrolling or cut-off text, and one that a second Next moves on at once.

## Status (2026-12-03)

Everything above is built and on `main` at `6fe77b2`, behind a green gate: types 0 errors, lint
clean, unit 50/50, e2e 77 passed and 0 failed (projects `phone`, `small`, `popup`, `desktop`). The
work packages below are therefore follow-ups, not the first build. Not yet checked inside the real
Reddit pop-up: only at 717x640 in Playwright.

## As built, by size class

| size      | mode    | duel action bar | versus reading panel | extra rules that apply                         |
|-----------|---------|-----------------|----------------------|------------------------------------------------|
| 390x844   | phone   | 112 px          | 112 px               | none                                           |
| 360x640   | phone   | 112 px          | 112 px               | `@media (max-height: 700px)` blocks (see below) |
| 717x640   | compact | 104 px          | 92 px                | the same short-height blocks                   |
| 1280x800  | wide    | 88 px           | 104 px               | none                                           |
| 1920x1080 | wide    | 88 px           | 104 px               | draft only: `draft.css:747` (1600x950 and up)  |

Where each layout lives (the CSS is the source of truth for every other size):

- Duel: `src/client/index.css`. Bands `:510-:592`; the action bar plate `:918`; phone `:1185`;
  compact and wide share `:1220` (sizes are variables: `--band-h`, `--card-w`, `--moves-w`,
  `--hp-h`, `--hp-font`); wide only `:1254`. The column is `--duel-col: max(1100px, 80vw)` (`:452`).
- Draft: `src/client/screens/draft.css`. Short phone `:437`, compact `:495`, wide `:607`.
- Versus and result: `src/client/screens/screens.css`. Versus base `:30`, wide `:111`, compact
  `:317`; result card `:155`, short screens `:242`, compact `:368` and `:418`, wide `:371`.
- How to play: `src/client/tutorial/tutorial.css`. One sheet at most 720 px wide (`:19`); short
  screens `:415`.

## The layout contract (frozen)

`src/client/layout.ts`: `LayoutMode = 'phone' | 'compact' | 'wide'` (`:12`),
`layoutMode(width, height)` (`:32`), `useLayout()` (`:49`). No change is planned. A screen reads
`useLayout().mode`, sets `data-layout` on its root, and styles from that plus width and height media
queries. No screen reads the user agent, and no package below may add a fourth mode.

## Follow-up work packages

Four packages with no file in common, so they can be built at the same time. Rules for every
builder: never edit `src/shared/engine/**`; a package edits only the files it owns and reports a
need for any other file; existing assertions are never deleted or weakened; the gate is
`npm --prefix <repo> run test:types`, `run lint`, `run test:unit` (50/50) and
`E2E_PORT=4367 npm --prefix <repo> run test:e2e`. The specs run against `dist`, so nobody edits
`src/**` while an e2e run is going.

### (a) Duel HUD and tray

Owns `src/client/screens/Duel.tsx` and `src/client/index.css`.

1. **Skip during the knockout hold.** After the last turn's playback ends the duel holds for
   `END_HOLD_MS` (`Duel.tsx:44`) before the result, and Skip (`Duel.tsx:548`) does nothing in that
   time, because the wait is fixed when the playback finishes (`Duel.tsx:306-312`). Keep the hold's
   timer id in a ref; in `skip()`, when the playback is already done and the run has a result, clear
   the timer and call `onOver()` at once. Check: on the knockout turn, press Skip once a health bar
   reads 0, and the result heading shows within 500 ms.
2. **Full screen is a size up.** At 1920x1080 the tray stops at 108 px cards in a 1536 px column.
   Add one block after `index.css:1259`:
   `@media (min-width: 1600px) and (min-height: 950px) { .screen.duel[data-layout='wide'] { ... } }`
   setting `--card-w` with its last two terms raised to `12.5dvh` and `136px`, `--moves-w: 420px`,
   `--hp-h: 34px`, `--hp-font: 19px`, `--band-h: 104px`; and in the same query `.duel-who` 20 px,
   `.duel-tiles .cs-tile { --w: 72px }`, and the plate's type (`.duel-read-name` `:981`,
   `.duel-say` `:945`, `.duel-idle-title` `:960`, the chips and the detail line) up 3 px each.
   Check: at 1920x1080 each of your four cards is at least 128 px wide, and the tap spec for that
   size (`duel.spec.ts:216`) passes unchanged, including "the stage window keeps its height".
3. Nothing else: the phone, pop-up and laptop duel pass review as built.

### (b) Draft, versus and result

Owns `src/client/screens/Draft.tsx`, `draft.css`, `Versus.tsx`, `Result.tsx` and `screens.css`.

1. **Result card hugs its content in the pop-up.** `screens.css:439` gives every non-phone card
   `min-height: min(520px, 70dvh)`, which leaves empty bands inside it at 717x640. Limit that rule
   to `wide`; in `compact` the card is as tall as its content and sits centered in the free height.
   Check: at 717x640 the space between the card's last line and its bottom edge is at most 32 px.
2. **Full-screen versus and result.** In the same 1600x950 media query: versus (`screens.css:111`
   on) gets `max-width: 1760px`, cards up to 184 px (`17dvh`), the portrait 220 px (the `size` prop
   at `Versus.tsx:42`), `.vs-name` up to 72 px, `.vs-sub` 20 px, panel type 18 px with a 116 px
   panel; the result (`:371` on) gets its verdict, total and breakdown type up by a fifth. Tune the
   last constant of each `clamp` until the checks hold. Check: at 1920x1080 each versus card is at
   least 170 px wide and the block from the first hand's title to Start covers at least 75% of the
   height; reading any card still moves nothing; the score breakdown still shows whole.
3. **Short-phone draft words.** `draft.css:437-469` drops the effect line to 12 px and the bonus to
   11 px at 360x640. Try 13 px and 12 px; keep them only if "nothing in the draft overlaps or is cut
   off at 360x640" (`draft.spec.ts:313`) still passes on all six rounds.

### (c) How to play

Owns `src/client/tutorial/Tutorial.tsx` and `src/client/tutorial/tutorial.css`. No change is
needed at the five sizes: every step passes review at 360x640, 390x844 and 717x640, and the Next-only
walk is pinned by a spec. Open only if the review of the 1920x1080 shots (not yet looked at) finds
the 720 px sheet too small for the screen; the fix would be a wider sheet and larger type in the
same 1600x950 query.

### (d) e2e projects and specs

Owns `playwright.config.ts` and everything under `tests/e2e/`.

1. The four new checks named above: Skip ends the knockout hold (in `duel.spec.ts`, beside "the
   last turn plays out"), card widths at 1920x1080 for the duel and versus, the versus block's share
   of the height, and the pop-up result card's inner gap (the last three in `screens.spec.ts`).
   Each must fail on today's build and pass after its package lands.
2. Move the How to play tests (`draft.spec.ts:106-257`) to `tests/e2e/tutorial.spec.ts` with their
   assertions unchanged, so the draft and the tutorial are checked in separate files.
3. Only if a sideways phone is supported (see below): add 844x390 to the size lists at
   `duel.spec.ts:216`, `draft.spec.ts:313` and `screens.spec.ts:12`.

## Still undecided

1. **A phone on its side (844x390).** It gets `compact`, is untested and is likely cramped.
   Recommended: do not build a fifth layout. Under 430 px of height show a full-screen "Turn your
   phone upright to play" notice (one small component, wired in `src/client/game.tsx` by whoever
   integrates). Reddit's own app holds posts upright, so few players can reach this size.
2. **The Bonus line in a phone's duel read-out.** Hidden at `index.css:1193` because the 112 px
   strip has no fifth row. Recommended: leave it hidden; the draft and versus screens show it.
3. **How far to take full screen.** Packages (a)2 and (b)2 are polish for a size the pop-up rarely
   reaches. Recommended order: (a)1 and (b)1 first (both small), full screen after.
4. **The pop-up's true size.** 717x640 is the owner's measurement of one window. `compact` covers
   every box from 700 to 999 wide, but only 717x640 is pinned by a spec.
