// The whole daily loop in a browser against the mocked API: splash, draft, versus, duel, result.
// Every screen must fit the viewport with no page scroll; screenshots go to E2E_SHOTS when set.
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mockApi';

const SHOTS = process.env.E2E_SHOTS;

// The duel's 3D stage on the machine's GPU (Metal on a Mac), not software SwiftShader; see duel.spec.ts.
test.use({ launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } });

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
}

/** Nothing on screen spills past the viewport, and the page itself never scrolls. */
async function fits(page: Page) {
  const r = await page.evaluate(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const bad = [...document.querySelectorAll('.screen *')]
      .filter((e) => !e.closest('.dn') && !e.closest('[data-scrolls]'))
      .filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && (b.bottom > h + 1 || b.right > w + 1 || b.left < -1);
      })
      .map((e) => `${e.tagName}.${String((e as HTMLElement).className)}`)
      .slice(0, 5);
    return { bad, scroll: document.documentElement.scrollHeight - h };
  });
  expect(r.bad).toEqual([]);
  expect(r.scroll).toBeLessThanOrEqual(0);
}

/** Takes cards until the draft hands over to the versus screen, picking the second card once. */
async function draftAll(page: Page) {
  const start = page.getByRole('button', { name: 'Start the duel' });
  for (let i = 0; i < 12; i++) {
    const take = page.getByRole('button', { name: /^Take /, disabled: false });
    await expect(take.or(start)).toBeVisible();
    if (await start.isVisible()) break;
    if (i === 1) await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').nth(1).click();
    await take.click();
  }
  await expect(start).toBeVisible();
}

async function duelToEnd(page: Page, opts: { shotMid?: boolean } = {}) {
  for (let turn = 1; turn <= 40; turn++) {
    const over = page.getByRole('heading', { name: /Victory!|Defeated/ });
    if (await over.isVisible()) return;
    // Before a move is picked the button waits, disabled, reading "Pick a move".
    const waiting = page.getByRole('button', { name: 'Pick a move' });
    if (!(await waiting.isVisible())) {
      await page.waitForTimeout(150);
      continue;
    }
    await expect(waiting).toBeDisabled();
    // Prefer the first ready hand card, else Attack.
    const cards = page.getByRole('group', { name: 'Your cards' }).locator('button[data-state="ready"]');
    const target = (await cards.count()) > 0 && turn % 2 === 1 ? cards.first() : page.getByRole('group', { name: 'Moves' }).getByRole('button').first();
    await target.click();
    if (turn === 1) await shot(page, 'duel-lifted');
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeEnabled();
    await play.click();
    if (opts.shotMid && turn === 2) {
      await page.waitForTimeout(1500);
      await shot(page, 'duel-playback');
      await fits(page);
    }
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => undefined);
    await page.waitForTimeout(250);
  }
  await expect(page.getByRole('heading', { name: /Victory!|Defeated/ })).toBeVisible();
}

test('splash fits the inline post', async ({ page }) => {
  await mockApi(page);
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.width, height: 512 });
  await page.goto('/splash.html');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText('4-day streak')).toBeVisible();
  await fits(page);
  await page.waitForTimeout(400); // let the fade-in finish before the picture
  await shot(page, 'splash');
});

test('ranked daily: draft, versus, duel, result', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await mockApi(page);
  await page.goto('/game.html');
  await expect(page.getByRole('heading', { name: /^Pick 1 of \d$/ })).toBeVisible();
  await expect(page.getByText('Card 1 of 4')).toBeVisible();
  await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').nth(1).click();
  await fits(page);
  await shot(page, 'draft');

  await draftAll(page);
  await expect(page.getByRole('heading', { name: /^The / })).toBeVisible();
  await fits(page);
  await shot(page, 'versus');
  await page.getByRole('button', { name: 'Start the duel' }).click();

  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeDisabled();
  await fits(page);
  await shot(page, 'duel');
  await duelToEnd(page, { shotMid: true });

  await expect(page.getByText('#3 of 41')).toBeVisible();
  await page.waitForTimeout(1100);
  await fits(page);
  await shot(page, 'result');
  await page.getByRole('tab', { name: "Today's top 10" }).click();
  await expect(page.getByText('u/kintsugi_kat')).toBeVisible();
  await shot(page, 'result-board');

  await page.getByRole('button', { name: 'Share to comments' }).click();
  await expect(page.getByRole('button', { name: 'Shared to comments' })).toBeDisabled();

  await page.getByRole('button', { name: /Practice rematch/ }).click();
  await expect(page.getByRole('heading', { name: /^Pick 1 of \d$/ })).toBeVisible();
  await expect(page.getByText('Practice, not scored')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a finished day opens on the result', async ({ page }) => {
  await mockApi(page, { finished: true });
  await page.goto('/splash.html');
  await expect(page.getByRole('button', { name: 'See results' })).toBeVisible();
  await page.goto('/game.html');
  await expect(page.getByRole('heading', { name: /Victory!|Defeated/ })).toBeVisible();
  await expect(page.getByText('#3 of 41')).toBeVisible();
  await fits(page);
});

test('logged out: plays the day unsaved and offers login', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'one size is enough for the guest path');
  await mockApi(page, { loggedIn: false, community: false });
  await page.goto('/game.html');
  await expect(page.getByText('Guest, not saved')).toBeVisible();
  await draftAll(page);
  await page.getByRole('button', { name: 'Start the duel' }).click();
  await duelToEnd(page);
  await expect(page.getByRole('button', { name: 'Log in to save your score' })).toBeVisible();
  await page.waitForTimeout(1100);
  await shot(page, 'result-guest');
});

test('a failed load shows the themed fallback', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'one size is enough');
  await page.route('**/api/state', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'server', error: 'server error' }) }));
  await page.goto('/game.html');
  await expect(page.getByText('The lanterns flickered')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await shot(page, 'error');
});
