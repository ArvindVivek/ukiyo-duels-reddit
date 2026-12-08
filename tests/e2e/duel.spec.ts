// The duel screen on its own: a turn plays out on the stage clock, Skip lands it at once, the HUD
// bands never overlap the caption band and every control is a clear tap from a small phone through
// Reddit's desktop pop-up to full screen, and a browser without WebGL gets the 2D duel (and never
// downloads the 3D stage). Pictures go to E2E_SHOTS when set.
import { expect, test, type Page } from '@playwright/test';
import { draftToVersus } from './draftHelpers';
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
  await draftToVersus(page);
  await page.getByRole('button', { name: 'Start the duel' }).click();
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
  // A turn plays at its full pace (about 6 to 10 s) plus the late grace.
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 25_000 });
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

test('the last turn plays out on the stage before the result shows', async ({ page }) => {
  await toDuel(page);
  const vp = page.viewportSize()!;
  const over = page.getByRole('heading', { name: /Victory!|Defeated/ });
  const waiting = page.getByRole('button', { name: 'Pick a move' });
  const skip = page.getByRole('button', { name: 'Skip' });
  const lowest = () =>
    page.evaluate(() => Math.min(...[...document.querySelectorAll('.duel-bars [role="meter"]')].map((m) => Number(m.getAttribute('aria-valuenow')))));
  // Both portraits are marked once their pictures are in. A hit shakes a portrait in place: were it
  // remounted, its picture would blink back to the placeholder and the mark would be gone.
  const portraits = page.locator('.duel-bars .portrait');
  await expect(page.locator('.duel-bars .portrait[data-img="in"]')).toHaveCount(2);
  await portraits.evaluateAll((els) => els.forEach((e) => e.setAttribute('data-seen', '')));
  // Once a health bar is at zero the duel never goes back to "your turn": the last turn holds until
  // the result takes over. Watched from inside the page, because the gap was a single frame.
  await page.evaluate(() => {
    new MutationObserver(() => {
      const duel = document.querySelector('.screen.duel');
      if (!duel) return;
      const out = [...duel.querySelectorAll('.duel-bars [role="meter"]')].some((m) => m.getAttribute('aria-valuenow') === '0');
      const mode = duel.querySelector('.duel-plate')?.getAttribute('data-mode');
      if (out && mode !== 'turn') document.documentElement.setAttribute('data-move-after-ko', String(mode));
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  // Early turns are skipped; once either side is low the turns play in full, so the last one is seen.
  test.setTimeout(150_000);
  let sawEnd = false;
  let endAt = 0;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline && !(await over.isVisible())) {
    if (await waiting.isVisible()) {
      const low = (await lowest()) <= 8;
      const cards = page.getByRole('group', { name: 'Your cards' }).locator('button[data-state="ready"]');
      if ((await cards.count()) > 0) {
        await cards.first().click();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
      } else {
        await playAttack(page);
      }
      if (!low) await skip.click({ timeout: 2000 }).catch(() => undefined);
    } else if (!sawEnd && (await page.locator('.screen.duel').count()) > 0 && (await lowest()) === 0) {
      // A health bar is at zero and the duel is still on screen: the knockout holds before the result.
      sawEnd = true;
      await shot(page, `${test.info().project.name}-${vp.width}x${vp.height}-duel-ko`);
      await expectNoOverlap(page);
      await expect(page.locator('.duel-bars .portrait[data-seen][data-img="in"]')).toHaveCount(2);
      // By the blows the played cards and the roll read-outs have left the stage: nothing sits over
      // the fighters or a hit's number (at 360x640 a roll once covered the crit's number).
      const left = await page.evaluate(() => ({
        cards: [...document.querySelectorAll('.reveal')].filter((e) => Number(getComputedStyle(e).opacity) > 0.05).length,
        dice: document.querySelectorAll('.dice-who').length,
      }));
      expect(left.cards, 'played cards still over the stage at the knockout').toBe(0);
      expect(left.dice, 'rolls still over the stage at the knockout').toBe(0);
      // Skip on the knockout's last frame goes straight to the result.
      endAt = Date.now();
      await skip.click({ timeout: 2000 }).catch(() => undefined);
      await expect(over).toBeVisible({ timeout: 3000 });
      expect(Date.now() - endAt, 'Skip ended the knockout hold').toBeLessThan(1500);
    }
    await page.waitForTimeout(100);
  }
  await expect(over).toBeVisible();
  expect(sawEnd, 'the knockout was never on screen').toBe(true);
  expect(await page.locator('html').getAttribute('data-move-after-ko'), 'the action bar offered a move after the knockout').toBeNull();
});

for (const size of [
  { project: 'phone', width: 390, height: 844 },
  { project: 'popup', width: 717, height: 640 }, // Reddit's desktop pop-up
]) {
  test(`a turn reads beat by beat at ${size.width}x${size.height}`, async ({ page }) => {
    test.skip(test.info().project.name !== size.project, 'one project per size');
    await page.setViewportSize(size);
    await toDuel(page);
    await expect(page.locator('.duel-loading')).toHaveAttribute('data-done', '', { timeout: 15_000 });
    const tag = `beats-${size.width}x${size.height}`;
    // Turn 1 is an Attack against the rival's smoke: no die is thrown (the engine rolls only for
    // weapons and Lucky Roll), so it reads on the played cards alone. Both flip up and hold at full
    // strength long enough to read, and no die is faked.
    await playAttack(page);
    const read = await page.evaluate(
      () =>
        new Promise<{ fullMs: number; dice: number }>((done) => {
          const start = performance.now();
          let since = -1;
          let fullMs = 0;
          let dice = 0;
          const tick = () => {
            const cards = [...document.querySelectorAll('.reveal-card')];
            const full = cards.length === 2 && cards.every((c) => Number(getComputedStyle(c.parentElement!).opacity) > 0.99);
            if (full && since < 0) since = performance.now();
            if (!full && since >= 0) {
              fullMs = Math.max(fullMs, performance.now() - since);
              since = -1;
            }
            dice += document.querySelectorAll('.dice-who').length;
            const over = document.querySelector('.reveals[data-gone]') && since < 0;
            if (over || performance.now() - start > 6000) return done({ fullMs, dice });
            requestAnimationFrame(tick);
          };
          tick();
        }),
    );
    expect(read.fullMs, 'both played cards held up to be read').toBeGreaterThanOrEqual(1500);
    expect(read.dice, 'a die shown on a turn that rolled none').toBe(0);
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByLabel('Turn 2')).toBeVisible({ timeout: 5000 });
    await page.getByRole('group', { name: 'Your cards' }).getByRole('button', { name: /crit on/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    // While the turn plays, the action bar is no panel over the stage: only the caption's own pill
    // and a small Skip, still a full tap.
    const plate = await page.locator('.duel-plate').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(plate, 'the action bar draws no panel mid-turn').toBe('rgba(0, 0, 0, 0)');
    const skip = (await page.getByRole('button', { name: 'Skip' }).boundingBox())!;
    expect(skip.height).toBeGreaterThanOrEqual(43.5);
    expect(skip.width).toBeLessThan(120);
    // Both played cards face up in the middle, once they have flown in and turned over.
    await expect(page.locator('.reveal-card .uc-back')).toHaveCount(0, { timeout: 3000 });
    await page.waitForTimeout(450);
    await shot(page, `${tag}-1-reveal`);

    // The dice: each lands in its thrower's corner after the played cards have gone.
    await expect(page.locator('.dice-who').first()).toBeVisible({ timeout: 15_000 });
    // Measured in the page, frame by frame, on the last frame the rolls show within 450 ms of the
    // first: the labels leave before the blows, so a read after a clock wait and a screenshot (slow
    // under a loaded run) can land after they have gone.
    type Roll = { x: number; y: number; top: number; bottom: number };
    const { cardsUp, rolls } = await page.evaluate(
      () =>
        new Promise<{ cardsUp: number; rolls: { w: number; h: number; far: Roll | null; near: Roll | null } }>((done) => {
          const snap = () => {
            const mid = document.querySelector('.duel-mid')!.getBoundingClientRect();
            const at = (side: string): Roll | null => {
              const r = document.querySelector(`.dice-who[data-side="${side}"]`)?.getBoundingClientRect();
              return r ? { x: (r.left + r.right) / 2 - mid.left, y: (r.top + r.bottom) / 2 - mid.top, top: r.top, bottom: r.bottom } : null;
            };
            const cardsUp = [...document.querySelectorAll('.reveal')].filter((e) => Number(getComputedStyle(e).opacity) > 0.05).length;
            return { cardsUp, rolls: { w: mid.width, h: mid.height, far: at('far'), near: at('near') } };
          };
          const start = performance.now();
          let last = snap();
          const tick = () => {
            const now = snap();
            if (!now.rolls.far && !now.rolls.near) return done(last);
            last = now;
            if (performance.now() - start >= 450) return done(last);
            requestAnimationFrame(tick);
          };
          tick();
        }),
    );
    await shot(page, `${tag}-2-dice`);
    expect(cardsUp, 'played cards still up when the dice land').toBe(0);
    // Each roll in its thrower's corner of the stage window: theirs upper right, yours lower left,
    // never stacked on each other over the fighters.
    expect(rolls.far ?? rolls.near, 'a roll on the stage').not.toBeNull();
    if (rolls.far) expect([rolls.far.x > rolls.w / 2, rolls.far.y < rolls.h / 2], "their roll's corner").toEqual([true, true]);
    if (rolls.near) expect([rolls.near.x < rolls.w / 2, rolls.near.y > rolls.h / 2], "your roll's corner").toEqual([true, true]);
    if (rolls.far && rolls.near) expect(rolls.far.bottom, 'the two rolls stack').toBeLessThanOrEqual(rolls.near.top);
    // Gone before the blows, so a roll never covers a hit's number.
    await expect(page.locator('.dice-who')).toHaveCount(0, { timeout: 3000 });

    // The hit: its number over the fighter who took it.
    // It shows at full strength and stays that way long enough to read (it holds ~1.2s before fading).
    // Read on the number's own animation clock (a phone screenshot can take half a second).
    const num = page.locator('.dn').first();
    await expect(num).toBeVisible({ timeout: 15_000 });
    const opacityAt = (ms: number) =>
      num.evaluate(
        (e, at) =>
          new Promise<{ t: number; opacity: string }>((done) => {
            const tick = () => {
              const t = Number(e.getAnimations()[0]?.currentTime ?? Infinity);
              if (t >= at) return done({ t, opacity: getComputedStyle(e).opacity });
              requestAnimationFrame(tick);
            };
            tick();
          }),
        ms,
      );
    const early = await opacityAt(250);
    expect(early.t, 'checked soon after the hit').toBeLessThan(600);
    expect(early.opacity, 'the damage number at the hit').toBe('1');
    await expectNoOverlap(page);
    const later = await opacityAt(1100);
    expect(later.t, 'checked about a second after the hit').toBeLessThan(1300);
    expect(later.opacity, 'the damage number a second after the hit').toBe('1');
    // The shot comes after the checks: a phone screenshot can take most of a second.
    await shot(page, `${tag}-3-impact`);

    // The settle, then the hand comes back.
    await page.waitForTimeout(1600);
    await shot(page, `${tag}-4-settle`);
    await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 25_000 });
  });
}

/**
 * Every control on the duel screen can be tapped: it is at least 44px each way, it shares no pixel
 * with another control, and nothing else sits on top of its middle.
 */
async function expectClearTaps(page: Page) {
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? e.tagName).trim().split(/[,.]/)[0]!.slice(0, 28);
    const buttons = [...document.querySelectorAll('.screen.duel button')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const boxes = buttons.map((e) => e.getBoundingClientRect());
    buttons.forEach((b, i) => {
      const r = boxes[i]!;
      if (r.width < 43.5 || r.height < 43.5) out.push(`small: ${name(b)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !(top === b || b.contains(top))) out.push(`covered: ${name(b)} by ${top ? `${top.tagName}.${String(top.className).split(' ')[0]}` : 'nothing'}`);
      boxes.forEach((o, j) => {
        if (j > i && r.left < o.right - 0.5 && o.left < r.right - 0.5 && r.top < o.bottom - 0.5 && o.top < r.bottom - 0.5) out.push(`overlap: ${name(b)} / ${name(buttons[j]!)}`);
      });
    });
    // A move's name stays inside its button and clear of its number ("Attack 2", never "Attack2").
    for (const chip of document.querySelectorAll('.move-chip')) {
      const label = chip.querySelector('.move-chip-name');
      if (!label) continue;
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = chip.getBoundingClientRect();
      const num = chip.querySelector('.move-chip-num')?.getBoundingClientRect();
      if (text.left < box.left + 2 || text.right > box.right - 2 || text.top < box.top || text.bottom > box.bottom) out.push(`move name spills: ${name(chip)}`);
      if (num && text.right > num.left - 2) out.push(`move name touches its number: ${name(chip)} by ${Math.round(text.right - num.left + 2)}px`);
    }
    return { out: [...new Set(out)].slice(0, 10), count: buttons.length, moves: document.querySelectorAll('.move-chip').length };
  });
  expect(problems.out).toEqual([]);
  // Six rival cards, your six, the four moves and the action button.
  expect(problems.count).toBeGreaterThanOrEqual(17);
  expect(problems.moves).toBe(4);
}

for (const size of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 717, height: 640 }, // Reddit's desktop pop-up
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]) {
  test(`every duel control is a clear tap at ${size.width}x${size.height}`, async ({ page }) => {
    // Sizes are set here, so one project each is enough: the phone project (three device pixels to
    // one) for the small sizes, the desktop project (one to one) for the big ones, where a stage
    // drawn at three to one would be a 5760px canvas.
    test.skip(test.info().project.name !== (size.width < 1000 ? 'phone' : 'desktop'), 'sizes are set here, one project is enough');
    await page.setViewportSize(size);
    await toDuel(page);
    await expect(page.locator('.duel-loading')).toHaveAttribute('data-done', '', { timeout: 15_000 });
    await page.waitForTimeout(500);
    const tag = `sizes-${size.width}x${size.height}`;
    await shot(page, `${tag}-duel-idle`);
    await expectClearTaps(page);
    await expectNoOverlap(page);
    // The stage window keeps its height whatever the action bar says: if a read-out made the bar
    // taller, the stage (and its camera) would jump every time a card is tapped.
    const stageHeight = () => page.locator('.duel-mid').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    const stage = await stageHeight();

    // One of your cards lifted: it rises in the tray, still clear of the action button.
    await page.getByRole('group', { name: 'Your cards' }).locator('button[data-state="ready"]').first().click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
    await page.waitForTimeout(300);
    await shot(page, `${tag}-duel-read-card`);
    await expectClearTaps(page);
    await expectNoOverlap(page);
    expect(await stageHeight(), 'reading your card').toBe(stage);

    // The longest read-out (Lucky Roll) and a rival card being read.
    await page.getByRole('group', { name: 'Moves' }).getByRole('button').nth(3).click();
    await page.waitForTimeout(300);
    await shot(page, `${tag}-duel-read-lucky`);
    await expectClearTaps(page);
    await expectNoOverlap(page);
    expect(await stageHeight(), 'reading Lucky Roll').toBe(stage);
    await page.getByRole('group', { name: "Rival's cards" }).getByRole('button').first().click();
    await expect(page.locator('.duel-plate')).toHaveAttribute('data-mode', 'theirs');
    await page.waitForTimeout(300);
    await shot(page, `${tag}-duel-read-rival`);
    await expectClearTaps(page);
    await expectNoOverlap(page);
    expect(await stageHeight(), "reading a rival's card").toBe(stage);
    // Reading a rival card picks nothing: the action button says whose it is, and waits.
    await expect(page.getByRole('button', { name: 'Their card' })).toBeDisabled();
    await expect(page.locator('.duel-read')).toContainText("The Ronin's card:");

    // Every card and move on the table reads without the bar growing: one tap each (a second tap on
    // a lifted card would play it).
    for (const group of ['Your cards', 'Moves', "Rival's cards"]) {
      const buttons = page.getByRole('group', { name: group }).getByRole('button');
      const n = await buttons.count();
      expect(n, group).toBe(group === 'Moves' ? 4 : 6);
      for (let i = 0; i < n; i++) {
        await buttons.nth(i).click();
        await expect(page.locator('.duel-read')).toBeVisible();
        expect(await stageHeight(), `reading ${group} ${i + 1}: ${await page.locator('.duel-read-name').textContent()}`).toBe(stage);
      }
    }

    // Mid-turn the only live control is Skip, and it is a clear tap too.
    await playAttack(page);
    const skip = page.getByRole('button', { name: 'Skip' });
    await expect(skip).toBeVisible();
    await page.waitForTimeout(1500);
    await shot(page, `${tag}-duel-playback`);
    await expectNoOverlap(page);
    expect(await stageHeight(), 'a caption mid-turn').toBe(stage);
    if (await skip.isVisible()) {
      const box = (await skip.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(box.width).toBeGreaterThanOrEqual(43.5);
      await skip.click({ timeout: 2000 }).catch(() => undefined);
    }
    await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: 8000 });
  });
}

for (const size of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 717, height: 640 }, // Reddit's desktop pop-up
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
  // A turn plays out on its own at its full planned pace (several seconds, so each beat can be
  // followed), never squeezed shorter and never stretched past its plan and the late grace.
  const t0 = Date.now();
  await playAttack(page);
  await expect(page.locator('.reveal-tag', { hasText: 'You' })).toBeVisible();
  const planned = Number(await page.locator('.screen.duel').getAttribute('data-turn-ms'));
  expect(planned, 'a turn several seconds long').toBeGreaterThanOrEqual(5000);
  await page.waitForTimeout(1200);
  await shot(page, 'fallback-2d-mid');
  await expect(page.getByRole('button', { name: 'Pick a move' })).toBeVisible({ timeout: planned + 5000 });
  const took = Date.now() - t0;
  expect(took).toBeGreaterThan(planned - 300);
  expect(took).toBeLessThan(planned + 2500);
  expect(stageChunks).toEqual([]);
});
