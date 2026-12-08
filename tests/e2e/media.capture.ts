// Devpost gallery images (not part of the default e2e run): the game at a phone, placed on a 1500x1000 backdrop.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockApi } from './mockApi';
import { draftToVersus } from './draftHelpers';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = resolve(HERE, '../../docs/media');
const font = (f: string) => readFileSync(resolve(HERE, '../../dist/client', f)).toString('base64');

type Shots = Record<string, Buffer>;
const shots: Shots = {};

async function snap(page: Page, key: string) {
  shots[key] = await page.screenshot();
}

async function compose(page: Page, file: string, phone: Buffer, title: boolean) {
  const img = `data:image/png;base64,${phone.toString('base64')}`;
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.setContent(`<!doctype html><style>
    @font-face{font-family:'Lilita One';src:url(data:font/woff2;base64,${font('lilita-one-latin-400-normal.woff2')})}
    @font-face{font-family:'Fredoka';font-weight:500;src:url(data:font/woff2;base64,${font('fredoka-latin-500-normal.woff2')})}
    html,body{margin:0;width:1500px;height:1000px;overflow:hidden;background:#14100e}
    body{background:radial-gradient(900px 700px at 78% 50%, rgba(210,58,64,.55), rgba(210,58,64,0) 70%),
      radial-gradient(700px 500px at 0% 100%, rgba(210,58,64,.18), rgba(210,58,64,0) 70%), #14100e;
      position:relative;font-family:'Fredoka'}
    .phone{position:absolute;top:50%;transform:translateY(-50%);height:880px;border-radius:44px;border:3px solid #55473d;box-shadow:0 30px 80px rgba(0,0,0,.6);display:block}
    h1{margin:0;font:400 150px/0.95 'Lilita One';color:#fff6e0;text-shadow:0 6px 0 #9d2327}
    p{margin:34px 0 0;white-space:nowrap;font:500 44px/1.3 'Fredoka';color:#c9b9a0}
    .bar{width:120px;height:10px;background:#D23A40;border-radius:5px;margin-bottom:36px}
    .t{position:absolute;left:100px;top:50%;transform:translateY(-50%);width:700px}
  </style>
  ${title ? `<div class="t"><div class="bar"></div><h1>Ukiyo<br>Duels</h1><p>One rival a day.<br>Draft, duel, top the board.</p></div>` : ''}
  <img class="phone" id="p" src="${img}">`);
  await page.waitForFunction(() => (document.getElementById('p') as HTMLImageElement).complete);
  // Phone on the right when there is a title, centered otherwise.
  await page.evaluate((t) => {
    const p = document.getElementById('p')!;
    const w = p.getBoundingClientRect().width;
    p.style.left = t ? `${1500 - w - 130}px` : `${(1500 - w) / 2}px`;
  }, title);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${file}`, clip: { x: 0, y: 0, width: 1500, height: 1000 } });
}

test('capture and compose', async ({ page, browser }) => {
  // Splash (the inline post, shorter than the full game).
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/splash.html');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText('4-day streak')).toBeVisible();
  await page.waitForTimeout(800);
  await snap(page, 'splash');

  // Draft: first offer.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/game.html');
  await expect(page.getByRole('group', { name: 'Cards on offer' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').first().click();
  await page.waitForTimeout(900);
  await snap(page, 'draft');

  // Duel: play a turn, catch it while the dice or a number are up.
  await page.goto('/game.html');
  await draftToVersus(page);
  await page.getByRole('button', { name: 'Start the duel' }).click();
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeDisabled();
  await page.locator('.duel-loading[data-done]').waitFor({ state: 'attached', timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.getByRole('group', { name: 'Moves' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.reveal[data-side="near"] [aria-label^="Attack"]')).toBeVisible({ timeout: 8000 });
  // Frames through the turn; the one with the most things up on the stage (rolls, numbers, cards) wins.
  let best = -1;
  const t0 = Date.now();
  while (Date.now() - t0 < 25_000) {
    // Never a frame while the 3D stage is still loading.
    const loading = (await page.locator('.duel-loading:not([data-done])').count()) > 0;
    const busy = loading ? -1 : await page.evaluate(
      () => document.querySelectorAll('.dice-who, .dn-lane > *, .die-chip, .reveal').length,
    );
    if (busy > best && busy > 0) {
      best = busy;
      await snap(page, 'duel');
      if (process.env.MEDIA_FRAMES) await page.screenshot({ path: `${process.env.MEDIA_FRAMES}/f-${Date.now() - t0}-${busy}.png` });
    }
    if (shots.duel && best >= 3) break;
    await page.waitForTimeout(120);
  }
  expect(shots.duel, 'no dice frame caught').toBeTruthy();

  // Result.
  await mockApi(page, { finished: 'win' });
  await page.goto('/game.html');
  await expect(page.getByRole('heading', { name: 'Victory!' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByText("Today's top 10").click();
  await page.waitForTimeout(700);
  await snap(page, 'result');

  const c = await browser.newPage({ deviceScaleFactor: 1 });
  await compose(c, 'thumbnail.png', shots.splash, true);
  await compose(c, 'gallery-1-splash.png', shots.splash, true);
  await compose(c, 'gallery-2-draft.png', shots.draft, false);
  await compose(c, 'gallery-3-duel.png', shots.duel, false);
  await compose(c, 'gallery-4-result.png', shots.result, false);
});
