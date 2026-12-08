// Everything about Ukiyo Duels' promo video: the words, the sounds, the music and the scripted play.
// capture.ts and tools/make-video.mjs are the shared pipeline (copied from Stud Swap); this file is the game.
import type { Helpers, VideoConfig } from './capture';

// Day 8 (2026-12-08), the Tanuki Trickster. A winning line for that day, found with the shared rules: in your three draft
// rounds keep the first card, then the second, then the second; then play Smoke Bomb, Hex Doll, Steel Sword and Blood
// Sickle. It wins in 4 turns with dice on turns 1, 3 and 4.
const DATE = '2026-12-08';
const KEEP = [0, 1, 1];
const PLAYS: { card: RegExp; caption: string | null }[] = [
  { card: /^Smoke Bomb/, caption: 'Smoke Bomb: they miss this turn' },
  { card: /^Hex Doll/, caption: 'Hex Doll weakens their hits' },
  { card: /^Steel Sword/, caption: 'Every swing rolls a die' },
  { card: /^Blood Sickle/, caption: 'Finish the Tanuki off' },
];

export const config: VideoConfig = {
  slug: 'ukiyo-duels',
  name: 'Ukiyo Duels',
  pitch: 'Draft a hand. Outguess today’s rival.',
  sub: 'r/UkiyoDuels',
  user: 'u/Individual-Job-9355',
  postTitle: 'Ukiyo Duels Day 8: can you beat the Tanuki?',
  postUrl: 'https://www.reddit.com/r/UkiyoDuels/comments/1yfm79u/ukiyo_duels_day_8_can_you_beat_the_tanuki/',
  inlineUrl: '/splash.html',
  gameUrl: '/game.html',
  accent: '#D23A40',
  glow: '210, 58, 64',
  outroLine: 'A new rival every day on Reddit',
  outroBy: 'Built on Devvit',
  // The first player of the day, as the server would answer: no one else on the board, a first win, no invented numbers.
  api: { date: DATE, username: 'Individual-Job-9355', alone: true, streak: 0, best: 0, tutorialDone: true },
  // The game itself plays no sound, so these are synthesized by make-video (see SFX there) at the logged moments.
  sfx: {
    pick: { files: ['pluck'], volume: 0.8 },
    tap: { files: ['tick'], volume: 0.7 },
    play: { files: ['pluckLow'], volume: 0.85 },
    // the rattle ends on its last knock, 0.34 s in, when the die shows its face
    dice: { files: ['rattle'], volume: 0.75, delay: -0.34 },
    hit: { files: ['taiko'], volume: 0.9 },
    win: { files: ['gong'], volume: 0.9 },
  },
  sfxCredit: 'synthesized by `tools/make-video.mjs` (its `SFX`: koto-like plucks, a wooden tick, a dice rattle, a taiko hit and a gong). Our own work; the game has no audio of its own.',
  music: { bpm: 90, root: 4, seed: 8, mood: 'koto' },
  youtube: {
    title: 'Ukiyo Duels: a daily card duel on Reddit (Devvit)',
    description:
      'A daily card duel on Reddit where you draft weapons, shields and charms, then pick a move each turn at the same time as a computer fighter. Everyone gets the same fighter and one scored try a day, with a shared top 10.\nPlay it in the post: https://www.reddit.com/r/UkiyoDuels/comments/1yfm79u/ukiyo_duels_day_8_can_you_beat_the_tanuki/\nBuilt on Devvit for the Reddit Game of the Day hackathon.',
    tags: ['Ukiyo Duels', 'Devvit', 'Reddit', 'card game', 'daily game', 'ukiyo-e', 'web game', 'hackathon'],
  },

  async beats(h: Helpers) {
    const { ui } = h;
    const yourTurn = ui.getByRole('button', { name: 'Tap a card to choose' });
    const start = ui.getByRole('button', { name: 'Start the duel' });
    const pickMove = ui.getByRole('button', { name: 'Pick a move' });

    // 1. the title card: the name, the pitch and a large live view of today's post
    h.beat('title', 2.2);
    await h.wait(3600);
    await h.stage('intro', false);
    await h.wait(700);

    // 2. the post slides into the feed and is tapped open
    h.beat('feed', 2.6);
    await h.stage('slideIn');
    await h.wait(1000);
    await h.caption('A new rival every day');
    await h.wait(1900);
    await h.press(h.page.frameLocator('#inline').getByRole('button').first());
    await h.stage('openApp');
    await h.wait(900);

    // 3. how to play: the draft, with the real picks
    h.beat('draft', 1.6);
    await h.caption('Split card pairs with the rival');
    for (let i = 0; ; i++) {
      await start.or(yourTurn).waitFor({ timeout: 20000 });
      if (await start.isVisible()) break;
      if (i === 1) await h.caption('You keep one, it gets the other');
      await h.tap(ui.getByRole('group', { name: 'Cards on offer' }).getByRole('button').nth(KEEP[i]!), 'pick');
      await h.wait(350);
      await h.tap(ui.getByRole('button', { name: /^Keep / }), 'tap');
      await yourTurn.waitFor({ state: 'hidden' });
    }
    h.beat('versus', 1.6);
    await h.caption('Then outguess it, turn by turn');
    await h.wait(1300);
    await h.tap(start, 'tap');
    await ui.locator('.duel-loading[data-done]').waitFor({ state: 'attached', timeout: 20000 });

    // 4. the duel, to the end: a card, then Play, then the turn plays out on the stage
    for (const [k, play] of PLAYS.entries()) {
      await pickMove.waitFor({ timeout: 30000 });
      h.beat(`turn${k + 1}`, 1.6);
      if (play.caption) await h.caption(play.caption);
      await h.wait(k === 0 ? 900 : 300);
      await h.tap(ui.getByRole('group', { name: 'Your cards' }).getByRole('button', { name: play.card }), 'pick');
      await h.wait(300);
      await h.tap(ui.getByRole('button', { name: 'Play', exact: true }), 'play');
      if (k === 2) {
        await ui.locator('.dice-who').first().waitFor({ timeout: 15000 });
        h.beat('dice', 0.3);
      }
    }

    // 5. the result and today's board (the player alone on it: the first of the day)
    await ui.locator('.rs-verdict').waitFor({ timeout: 40000 });
    h.beat('result', 1.6);
    await h.caption('Your score, then the board');
    await h.wait(2000);
    await h.tap(ui.getByRole('tab', { name: /top 10/i }), 'tap');
    h.beat('board', 1.4);
    await h.wait(2600);

    // 6. the closing card, with the finished post live beside it
    await h.stage('outroShot', '/game.html');
    await h.wait(600);
    h.beat('outro', 2.6);
    await h.caption(null);
    await h.stage('outro', true);
    await h.wait(3800);
  },
};
