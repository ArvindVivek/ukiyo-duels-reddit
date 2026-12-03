// The duel screen on its own: a turn plays out on the stage clock, Skip lands it at once, the HUD
// bands never overlap the caption band at a small phone, a tall phone and a laptop, and a browser
// without WebGL gets the 2D duel (and never downloads the 3D stage).
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mockApi';

const SHOTS = process.env.E2E_SHOTS;

// Draw the 3D stage on the machine's GPU (Metal on a Mac) instead of software SwiftShader, which
// manages a frame or two a second with several workers. Ignored where there is no Metal.
test.use({ launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } });

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function toDuel(page: Page) {
  await mockApi(page);
  await page.goto('/game.html');
  // Take the first card each round until the versus screen offers the duel.
  const start = page.getByRole('button', { name: 'Start the duel' });
  for (let i = 0; i < 12; i++) {
    const take = page.getByRole('button', { name: /^Take /, disabled: false });
    await expect(take.or(start)).toBeVisible();
    if (await start.isVisible()) break;
    await take.click();
  }
  await start.click();
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeDisabled();
}

async function playAttack(page: Page) {
  await page.getByRole('group', { name: 'Moves' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
}

type Box = { top: number; bottom: number; left: number; right: number };

/** The boxes of the HUD bands and everything in them, against the caption band. */
async function bands(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element): Box => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const one = (sel: string) => {
      const e = document.querySelector(sel);
      return e ? box(e) : null;
    };
    const inside = (sel: string) => [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().height > 0).map(box);
    return {
      band: one('.duel-band'),
      caption: one('.duel-caption'),
      top: one('.duel-top'),
      bottom: one('.duel-bottom'),
      mid: one('.duel-mid'),
      hud: [...inside('.duel-top *'), ...inside('.duel-bottom *')],
      reveals: inside('.reveal'),
      h: window.innerHeight,
    };
  });
}

const overlaps = (a: Box, b: Box) => a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5 && a.left < b.right - 0.5 && b.left < a.right - 0.5;

async function expectNoOverlap(page: Page) {
  const b = await bands(page);
  expect(b.band).not.toBeNull();
  const band = b.band!;
  // The bands stack: top, then the stage window, then the caption band, then your hand.
  expect(b.top!.bottom).toBeLessThanOrEqual(b.mid!.top + 0.5);
  expect(b.mid!.bottom).toBeLessThanOrEqual(band.top + 0.5);
  expect(band.bottom).toBeLessThanOrEqual(b.bottom!.top + 0.5);
  expect(b.bottom!.bottom).toBeLessThanOrEqual(b.h + 0.5);
  // Nothing in the HUD reaches into the caption band, and the caption stays inside it.
  expect(b.hud.filter((x) => overlaps(x, band))).toEqual([]);
  if (b.caption) {
    expect(b.caption.top).toBeGreaterThanOrEqual(band.top - 0.5);
    expect(b.caption.bottom).toBeLessThanOrEqual(band.bottom + 0.5);
  }
  // The played cards stay in the stage window, clear of both HUD bands.
  for (const r of b.reveals) {
    expect(r.top).toBeGreaterThanOrEqual(b.mid!.top - 0.5);
    expect(r.bottom).toBeLessThanOrEqual(b.mid!.bottom + 0.5);
  }
}

test('a turn plays out on its own, and Skip lands one at once', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await toDuel(page);
  await expect(page.getByLabel('Turn 1')).toBeVisible();

  // Turn 1 plays by itself: Skip shows, both cards reveal, then the hand comes back. (Its pace is
  // pinned in the 2D test; a software-rendered 3D stage here draws a frame or two a second.)
  await playAttack(page);
  await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();
  await expect(page.locator('.reveal-tag', { hasText: 'You' })).toBeVisible();
  await expect(page.locator('.reveal[data-side="near"] [aria-label^="Attack"]')).toBeVisible({ timeout: 4000 });
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel('Turn 2')).toBeVisible();

  // Turn 2, skipped right away: the hand is back well before the turn could have played.
  await playAttack(page);
  const skip = page.getByRole('button', { name: 'Skip' });
  await expect(skip).toBeVisible();
  const t1 = Date.now();
  await skip.click();
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 3000 });
  expect(Date.now() - t1).toBeLessThan(1500);
  await expect(page.getByLabel('Turn 3')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const size of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`nothing overlaps the caption band at ${size.width}x${size.height}`, async ({ page }) => {
    test.skip(test.info().project.name !== 'phone', 'sizes are set here, one project is enough');
    await page.setViewportSize(size);
    await toDuel(page);
    await expectNoOverlap(page);
    await playAttack(page);
    // Mid-turn: the reveal, a caption, numbers.
    await expect(page.locator('.duel-caption').first()).toBeVisible();
    await page.waitForTimeout(900);
    await expectNoOverlap(page);
    await page.waitForTimeout(700);
    await expectNoOverlap(page);
    const skip = page.getByRole('button', { name: 'Skip' });
    if (await skip.isVisible()) await skip.click({ timeout: 2000 }).catch(() => undefined);
    await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 8000 });
    // A card selected: its read-out takes the caption band, still inside it.
    await page.getByRole('group', { name: 'Moves' }).getByRole('button').nth(1).click();
    await expectNoOverlap(page);
  });
}

test('without WebGL the duel plays on the 2D stage', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'one size is enough');
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
      if (id === 'webgl' || id === 'webgl2' || id === 'experimental-webgl') return null;
      return (real as (...a: unknown[]) => unknown).call(this, id, ...rest);
    } as typeof real;
  });
  const stageChunks: string[] = [];
  page.on('request', (r) => {
    if (/BattleStage|\.glb$/.test(r.url())) stageChunks.push(r.url());
  });
  await toDuel(page);
  await expect(page.getByTestId('stage-2d')).toBeVisible();
  await expect(page.locator('.duel-stage canvas')).toHaveCount(0);
  // A turn plays out on its own within its pace: about 2 to 3.5 s, never past 5.
  const t0 = Date.now();
  await playAttack(page);
  await expect(page.locator('.reveal-tag', { hasText: 'You' })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, 'fallback-2d-mid');
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 8000 });
  const took = Date.now() - t0;
  expect(took).toBeGreaterThan(1500);
  expect(took).toBeLessThan(5000);
  expect(stageChunks).toEqual([]);
});
