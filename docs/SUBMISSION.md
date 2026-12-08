# Devpost submission: Ukiyo Duels

Copy each field into the Devpost form as is.

## Project overview

**Project name** (60 characters max)

Ukiyo Duels: Daily Duel

**Elevator pitch** (200 characters max)

One rival a day, one shot at it. Split six pairs of cards with today's rival, then outguess it turn by turn in a woodblock-print duel. The whole subreddit fights the same rival for the top 10.

## Project details

**About the project**

```markdown
## Inspiration

Ukiyo Duels started as a web card-duel game: build a hand of weapons, shields and charms, then outguess another player turn by turn in an old-Japan arena. Duels are short and tense, so we wanted to see whether one duel a day could become something a whole subreddit shares, the same way a daily word puzzle does.

## What it does

Every day a new post goes up with one rival fighter. Everyone who opens the post faces the same rival with the same cards.

- **Draft:** six pairs of cards. On half of them you keep one card and the rival gets the other; on the rest the rival picks first. You leave with 4 cards and 2 abilities.
- **Duel:** you and the rival choose a move at the same time, then both play out on the stage: swings, blocks, dice rolls and damage. The fight ends at a knockout or after 20 turns.
- **Score:** a win scores more for health left and turns saved. You get one scored try a day; rematches after that are free practice.
- **Community:** the result screen shows your rank, today's top 10, your streak (shown as user flair), and a one-tap "Share to comments" that posts your result under the day's post.

## How we built it

- Devvit Web: an inline splash in the post opens the full game.
- The duel engine is copied over from the original game unedited, so the rules and the rival AI are the real thing.
- The Devvit server (Hono and Redis) runs the draft and the duel and checks every move, so scores on the board can be trusted.
- A balance simulator plays thousands of duels per day and rerolls days that are too easy or too hard.
- A daily scheduler posts the new duel at midnight UTC, and a moderator menu item can post it by hand.

## Challenges

- Fitting a full card duel into a phone-sized post with no scrolling.
- Making turns readable: every card, die and blow is held on the stage long enough to follow.
- Keeping one shared daily rival fair for everyone while still being a real fight.

## What we learned

A daily format changes the design. One scored try makes every choice matter, and a shared rival gives the comments something to talk about.

## What's next

Weekly themed rivals, a season ladder, and rivals drafted by the community.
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
