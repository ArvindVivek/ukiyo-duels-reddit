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
