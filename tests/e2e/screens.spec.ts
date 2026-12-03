// Versus and the result at phone, Reddit pop-up, wide and full-screen sizes: both fill the height,
// nothing spills past the viewport, and the result reads right for a win and for a loss. The
// full-screen size also pictures How to play and the draft. Pictures go to E2E_SHOTS when set.
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mockApi';
import { draftToVersus } from './draftHelpers';

const SHOTS = process.env.E2E_SHOTS;

test.use({ launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } });

const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 717, height: 640 }, // Reddit's desktop pop-up
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const vp = page.viewportSize()!;
  await page.screenshot({ path: `${SHOTS}/sizes-${vp.width}x${vp.height}-${name}.png` });
}

/** Nothing spills past the viewport (inner scroll boxes aside), and the page never scrolls. */
async function fits(page: Page) {
  const r = await page.evaluate(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const bad = [...document.querySelectorAll('.screen *')]
      .filter((e) => !e.closest('[data-scrolls]'))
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

/** The screen's last block reaches near the bottom: the layout uses the height it is given. */
async function fillsHeight(page: Page, selector: string) {
  const gap = await page.evaluate((sel) => window.innerHeight - document.querySelector(sel)!.getBoundingClientRect().bottom, selector);
  expect(gap).toBeLessThan(40);
}

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.beforeEach(async ({ page }) => {
      test.skip(test.info().project.name !== 'desktop', 'sizes are set here, one project is enough');
      await page.setViewportSize(size);
    });

    test('versus shows both hands and reads a tapped card', async ({ page }) => {
      await mockApi(page);
      await page.goto('/game.html');
      await draftToVersus(page);
      await expect(page.getByRole('heading', { name: /^The / })).toBeVisible();
      await fits(page);
      if (size.width < 600) await fillsHeight(page, '.vs-start');
      await page.waitForTimeout(400);
      await shot(page, 'versus');
      // Where everything sits before a card is read: the two rows of cards, the panel, the button.
      const places = () =>
        page.evaluate(() => [...document.querySelectorAll('.vs-row, .vs-read, .vs-start')].map((e) => `${Math.round(e.getBoundingClientRect().top)}-${Math.round(e.getBoundingClientRect().bottom)}`).join(' '));
      const before = await places();
      await page.getByRole('group', { name: 'Their hand' }).getByRole('button').nth(1).click();
      await expect(page.locator('.vs-reading-name')).toBeVisible();
      await fits(page);
      await shot(page, 'versus-read');
      // Reading a card moves nothing: the panel is already the height of the longest read-out.
      for (const group of ['Their hand', 'Your hand']) {
        const buttons = page.getByRole('group', { name: group }).getByRole('button');
        await expect(buttons).toHaveCount(6);
        for (let i = 0; i < 6; i++) {
          await buttons.nth(i).click();
          const name = await page.locator('.vs-reading-name').textContent();
          expect(await places(), `the layout moved when ${name} was read`).toBe(before);
        }
      }
      await fits(page);
    });

    for (const outcome of ['win', 'loss'] as const) {
      test(`result after a ${outcome}`, async ({ page }) => {
        await mockApi(page, { finished: outcome });
        await page.goto('/game.html');
        await expect(page.getByRole('heading', { name: outcome === 'win' ? 'Victory!' : 'Defeated' })).toBeVisible();
        await expect(page.getByText(/points each/).first()).toBeVisible();
        await page.waitForTimeout(1100);
        await fits(page);
        // A phone's result card fills the height; a wide one sits centered at its own size.
        if (size.width < 600) await fillsHeight(page, '.rs-actions');
        // The breakdown shows whole: its box may scroll for a long board, never for the score.
        const hidden = await page.locator('.rs-box').evaluate((e) => e.scrollHeight - e.clientHeight);
        expect(hidden, 'px of the score breakdown hidden below its box').toBeLessThanOrEqual(1);
        await expect(page.locator('.rs-box').getByText('Total')).toBeInViewport({ ratio: 1 });
        await shot(page, `result-${outcome}`);
      });
    }

    test('splash', async ({ page }) => {
      await mockApi(page);
      await page.setViewportSize({ width: size.width, height: Math.min(size.height, 512) });
      await page.goto('/splash.html');
      await expect(page.getByText(/Keep one card, hand them the other/)).toBeVisible();
      await fits(page);
      await page.waitForTimeout(400);
      await shot(page, 'splash');
    });
  });
}

test('pop-up result card hugs its content, with no empty band', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'sizes are set here, one project is enough');
  await page.setViewportSize({ width: 717, height: 640 });
  await mockApi(page, { finished: 'win' });
  await page.goto('/game.html');
  await expect(page.getByRole('heading', { name: 'Victory!' })).toBeVisible();
  await page.waitForTimeout(1100);
  const band = await page.evaluate(() => {
    const card = document.querySelector('.rs-card')!;
    const last = card.lastElementChild!;
    return card.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
  });
  expect(band, 'px between the last child and the card bottom').toBeLessThanOrEqual(24);
});

test('a phone on its side is asked to turn upright', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'sizes are set here, one project is enough');
  await page.setViewportSize({ width: 844, height: 390 });
  await mockApi(page);
  await page.goto('/game.html');
  const notice = page.getByText('Turn your phone upright');
  await expect(notice).toBeVisible();
  const covers = await page.getByTestId('rotate-notice').evaluate((e) => {
    const b = e.getBoundingClientRect();
    return b.width >= window.innerWidth && b.height >= window.innerHeight;
  });
  expect(covers).toBe(true);
  await shot(page, 'rotate-notice');
  // Upright again: the notice goes away.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(notice).toBeHidden();
});

test('full screen: How to play and the draft', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one project is enough');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mockApi(page, { tutorialDone: false });
  await page.goto('/game.html');
  const dialog = page.getByRole('dialog', { name: 'How to play' });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'tut-1');
  await dialog.locator('[data-tut-offer="0"]').getByRole('button').click();
  await page.waitForTimeout(700);
  await shot(page, 'tut-1-kept');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'tut-2');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'tut-3');
  await dialog.getByRole('button', { name: /^Attack/ }).click();
  await page.waitForTimeout(700);
  await shot(page, 'tut-3-hit');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'tut-4');
  await dialog.getByRole('button', { name: 'Start drafting' }).click();
  await expect(dialog).toBeHidden();

  await page.waitForTimeout(400);
  await fits(page);
  await shot(page, 'draft-start');
  await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').first().click();
  await page.getByRole('button', { name: /^Keep / }).click();
  await expect(page.getByText(/keeps .+, you get /)).toBeVisible();
  await shot(page, 'draft-rival-beat');
  await expect(page.getByRole('heading', { name: 'Round 3 of 6' })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  await fits(page);
  await shot(page, 'draft-mid');
});
