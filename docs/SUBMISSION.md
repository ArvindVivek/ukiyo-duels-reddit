# Devpost submission: Ukiyo Duels

Copy each field into the Devpost form as is.

## Project overview

**Project name** (60 characters max)

Ukiyo Duels: Daily Duel

**Elevator pitch** (200 characters max)

A daily card duel on Reddit where you draft weapons, shields and charms, then pick a move each turn at the same time as a computer fighter. Everyone gets the same fighter and one scored try a day.

## Project details

**About the project**

```markdown
## Inspiration

Ukiyo Duels started as my web card-duel game, where you build a hand of weapons, shields and charms and then try to outguess another player turn by turn in an old-Japan arena. The duels are short and tense, which got me wondering whether one duel a day could become something a whole subreddit shares, the way people swap results for a daily word puzzle, and a daily Reddit post already gives everyone the same place to show up and compare.

## What it does

Every day at 00:00 UTC a new post goes up with one rival (one of the 8 fighters from the original game), and everyone who opens it faces that same rival with the same cards. The day starts with a pair draft of six rounds, each showing two like-for-like options such as two weapons or two abilities. You keep one option in rounds 1, 3 and 5 and hand the other to the rival, the rival does the same to you in rounds 2, 4 and 6, and both sides leave with 4 cards and 2 abilities. Every pair is shown from the start, so you can plan around the rival's hand.

Then you and the rival pick a move at the same time, and both play out on a 3D stage with animated fighters, thrown kunai and dice rolls until a knockout or turn 20. Wins score more for health left and turns saved, and you get one scored try a day, with free practice rematches after that. The result screen shows your rank, the day's top 10, your streak (also set as user flair) and a "Share to comments" button.

## How I built it

It's a Devvit Web app whose inline splash opens the full React game. The duel engine, rival AI and draft are vendored from the original game unedited, so the rules are the real thing rather than a remake. Around it I built an authoritative Devvit server on Hono and Redis that runs the draft, the duel and the scoring, and since each ranked run keeps a replayable log of your picks and moves, the server re-checks every move before a score reaches the board.

Each UTC day has its own seed, which picks six pairs from a curated table. To keep the days fair I wrote a balance simulator that plays thousands of duels per day, rerolls any day where a typical player would win less than 25% or more than 85% of the time, and checks that no pair has a clearly better card. A scheduler posts each new duel, and moderators also get a menu item for it.

## Challenges I ran into

Honestly the hardest part was fitting a card duel into every box Reddit gives you. When I first played it inside Reddit's desktop pop-up (about 717x640), the side-by-side layout was squeezed into a box far too small for it, which pushed me to rebuild every screen around three layout modes picked from the box's width and height (phone, compact and wide), with Playwright specs at five sizes from 360x640 up to 1920x1080 checking that every tap target is at least 44 px and nothing overlaps or gets cut off.

Making turns readable was the other big one, since both moves resolve at once. Every card, die and blow is held on the stage long enough to follow, and the action bar keeps a fixed height so the camera never jumps.

## Accomplishments I'm proud of

I'm proud that the engine came over without a single edit, so the duel plays exactly like the original. I'm also happy with the pair draft, which turned out to be more fun than I expected: since no pair has an obvious winner, the choice comes down to wait turns, combos and your plan, and every card you pass on is one the rival will swing at you later.

## What I learned

A daily format changes the design more than any single feature does. One scored try makes every pick count, and a shared rival gives the comments something concrete to talk about. I also learned to test inside the real container early, because a phone layout can fall apart in a pop-up you never measured.

## What's next

First I want weekly themed rivals. The daily seed already decides the rival and the pairs, so a theme could shape a whole week (say, pairs that lean toward shields and heals) and give regulars a reason to compare notes across seven days. I'd also like a season ladder that adds up daily scores over a few weeks, since the streak and the top 10 only reward a single day right now, and a ladder would give steady players something to climb even on days they miss the board.

Further out, I'd like the subreddit to help build rivals, say by voting in the comments on an upcoming day's pairs, so the community does more than share a leaderboard. On the technical side, I plan to check the layouts inside the real Reddit pop-up rather than only at 717x640 in Playwright, and to show a "turn your phone upright" notice on very short sideways screens instead of building another layout.
```

**Built with**

devvit, devvit-web, typescript, react, hono, redis, vite, three.js, vitest, playwright

**"Try it out" links**

- Demo post: https://www.reddit.com/r/UkiyoDuels/comments/1yfm79u/ukiyo_duels_day_8_can_you_beat_the_tanuki/
- App page: https://developers.reddit.com/apps/ukiyo-duels
- Source: https://github.com/ArvindVivek/ukiyo-duels-reddit (public)
- Original game: https://ukiyoduels.vercel.app

**Video demo link:** your YouTube link for `docs/media/demo.mp4` (title and description in `docs/media/YOUTUBE.md`).

## Additional info

- **Reddit username:** u/Individual-Job-9355
- **developers.reddit.com app page:** https://developers.reddit.com/apps/ukiyo-duels
- **Link to test post:** https://www.reddit.com/r/UkiyoDuels/comments/1yfm79u/ukiyo_duels_day_8_can_you_beat_the_tanuki/ (r/UkiyoDuels must be public)
- **Is this submission a ported game?** Yes
- **Link to the original game:** https://ukiyoduels.vercel.app
- **Sponsor / special prizes:** Feedback Awards (only after the feedback survey is submitted)
