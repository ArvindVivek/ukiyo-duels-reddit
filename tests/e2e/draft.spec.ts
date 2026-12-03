// The pair draft and How to play against the mocked API: the tutorial's first-open rule and its
// always-live Next, the draft's three picks with the rival's three played back by themselves, and a
// layout check that nothing in the draft overlaps or is cut off from a small phone through Reddit's
// desktop pop-up to full screen. Pictures go to E2E_SHOTS when set.
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mockApi';
import { keepOne } from './draftHelpers';

const SHOTS = process.env.E2E_SHOTS;

test.use({ launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } });

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const vp = page.viewportSize()!;
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${vp.width}x${vp.height}-${name}.png` });
}

/**
 * The draft's parts sit apart and inside the viewport, and no text is cut off: the screen's blocks
 * never overlap one another, everything inside an option stays inside it, and the names, effect
 * lines and round labels show in full.
 */
async function draftLaidOut(page: Page) {
  const r = await page.evaluate(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const box = (e: Element) => e.getBoundingClientRect();
    const name = (e: Element) => `${e.tagName}.${String((e as HTMLElement).className).split(' ')[0]}`;
    const meets = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const problems: string[] = [];
    const blocks = [...document.querySelectorAll('.app-header, .dr-hand, .dr-rounds, .dr-main')];
    blocks.forEach((a, i) =>
      blocks.slice(i + 1).forEach((b) => {
        if (meets(box(a), box(b))) problems.push(`overlap ${name(a)} / ${name(b)}`);
      }),
    );
    const inMain = [...document.querySelectorAll('.dr-head, .dr-line, .dr-pair, .dr-cta'), ...document.querySelectorAll('.dr-opt')].filter(
      (e, _i, all) => !(e.classList.contains('dr-pair') && all.some((o) => o.classList.contains('dr-opt'))),
    );
    inMain.forEach((a, i) =>
      inMain.slice(i + 1).forEach((b) => {
        if (meets(box(a), box(b))) problems.push(`overlap ${name(a)} / ${name(b)}`);
      }),
    );
    for (const opt of document.querySelectorAll('.dr-opt')) {
      const o = box(opt);
      // The card's own lift and glow may reach past its box by design; its box and the words may not.
      for (const e of opt.querySelectorAll('.dr-opt-card, .dr-opt-info, .dr-opt-info *')) {
        const b = box(e);
        if (b.width === 0 || b.height === 0) continue;
        if (b.left < o.left - 1 || b.right > o.right + 1 || b.top < o.top - 1 || b.bottom > o.bottom + 1) problems.push(`spills ${name(e)}`);
      }
    }
    for (const e of document.querySelectorAll('.screen *')) {
      const b = box(e);
      if (b.width > 0 && b.height > 0 && (b.bottom > h + 1 || b.right > w + 1 || b.left < -1 || b.top < -1)) problems.push(`off screen ${name(e)}`);
    }
    for (const e of document.querySelectorAll('.dr-opt-name, .dr-effect, .dr-round-names, .dr-line, .dr-hand-name, .dr-stat')) {
      const el = e as HTMLElement;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) problems.push(`cut off ${name(e)}`);
    }
    // Every control is a comfortable tap: at least 44px tall and wide.
    for (const e of document.querySelectorAll('.dr button')) {
      const b = box(e);
      if (b.width > 0 && (b.height < 43.5 || b.width < 43.5)) problems.push(`small tap ${name(e)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    return { problems: [...new Set(problems)].slice(0, 8), scroll: document.documentElement.scrollHeight - h };
  });
  expect(r.problems).toEqual([]);
  expect(r.scroll).toBeLessThanOrEqual(0);
}

/**
 * How to play fits its sheet at this step: nothing spills past the viewport or needs scrolling, no
 * line of words is cut off, and Skip and the forward button are comfortable taps with nothing on top.
 */
async function tutorialLaidOut(page: Page) {
  const problems = await page.evaluate(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const box = (e: Element) => e.getBoundingClientRect();
    const name = (e: Element) => `${e.tagName}.${String((e as HTMLElement).className).split(' ')[0]}`;
    const out: string[] = [];
    for (const e of document.querySelectorAll('.tut-sheet *')) {
      const b = box(e);
      if (b.width > 0 && b.height > 0 && (b.bottom > h + 1 || b.right > w + 1 || b.left < -1 || b.top < -1)) out.push(`off screen ${name(e)}`);
    }
    const body = document.querySelector('.tut-body')!;
    if (body.scrollHeight > body.clientHeight + 1) out.push(`the step needs scrolling by ${body.scrollHeight - body.clientHeight}px`);
    for (const e of document.querySelectorAll('.tut-text, .tut-after, .tut-hint, .tut-move-text, .tut-tray-label')) {
      const el = e as HTMLElement;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) out.push(`cut off ${name(e)}`);
    }
    for (const e of document.querySelectorAll('.tut-skip, .tut-next')) {
      const b = box(e);
      if (b.height < 43.5 || b.width < 43.5) out.push(`small tap ${name(e)} ${Math.round(b.width)}x${Math.round(b.height)}`);
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!top || !(top === e || e.contains(top))) out.push(`covered ${name(e)}`);
    }
    return [...new Set(out)].slice(0, 8);
  });
  expect(problems).toEqual([]);
}

test.describe('How to play', () => {
  test('shows on the first open, Skip hides it and marks it done, and it stays away after', async ({ page }) => {
    const api = await mockApi(page, { tutorialDone: false });
    await page.goto('/game.html');
    const dialog = page.getByRole('dialog', { name: 'How to play' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Keep one, give one' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Skip' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => api.tutorialPosts()).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('ukiyo:tutorial-done'))).toBe('1');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(dialog).toBeHidden();

    // "How to play" opens it again.
    await page.getByRole('button', { name: 'How to play' }).click();
    await expect(dialog).toBeVisible();
  });

  test('walks all four steps', async ({ page }) => {
    await mockApi(page, { tutorialDone: false });
    await page.goto('/game.html');
    const dialog = page.getByRole('dialog', { name: 'How to play' });
    const next = dialog.getByRole('button', { name: 'Next' });

    await expect(dialog).toBeVisible();
    await page.waitForTimeout(400); // past the 200ms fade-in, so the picture shows the settled sheet
    await shot(page, 'tut-1');
    // The way forward is there before anything is tapped: Next is live, and a line says what to do.
    await expect(next).toBeEnabled();
    await expect(dialog.getByText('Tap a card to keep it, or press Next.')).toBeVisible();
    await tutorialLaidOut(page);
    await dialog.locator('[data-tut-offer="0"]').getByRole('button').click();
    await expect(next).toBeEnabled();
    await expect(dialog.getByText('You choose three times')).toBeVisible();
    await expect(dialog.locator('.tut-after')).toHaveAttribute('data-show', '');
    await page.waitForTimeout(300);
    await shot(page, 'tut-1-kept');
    await tutorialLaidOut(page);
    // A step the player did themselves waits for them: it does not move on by itself.
    await page.waitForTimeout(3600);
    await expect(dialog.getByRole('heading', { name: 'Keep one, give one' })).toBeVisible();
    await next.click();

    await expect(dialog.getByRole('heading', { name: 'One card a turn' })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'tut-2');
    await tutorialLaidOut(page);
    await next.click();

    await expect(dialog.getByRole('heading', { name: 'Play a turn' })).toBeVisible();
    await expect(dialog.getByText('Tap Attack to play it, or press Next.')).toBeVisible();
    // The ring over the stage lifts once the stage is in, so the picture shows the fighters.
    await expect(dialog.locator('.tut-stage-loading')).toHaveAttribute('data-done', '', { timeout: 15_000 });
    await page.waitForTimeout(500);
    await shot(page, 'tut-3');
    await tutorialLaidOut(page);
    await dialog.getByRole('button', { name: /^Attack/ }).click();
    // The scripted turn is a real engine outcome where both Attack: each health bar drops by the
    // number that floats up beside it, and that is the Attack card's 2. The turn plays at the duel's
    // own pace (cards, dice, wind-up, then the hits), so the first number lands several seconds in.
    for (const [who, name] of [['you', 'Your health'], ['rival', "The Ronin's health"]] as const) {
      const meter = dialog.getByRole('meter', { name });
      const float = dialog.locator(`.tut-fighter[data-who="${who}"] .tut-float`);
      await expect(float).toHaveText('-2', { timeout: 12_000 });
      const max = Number(await meter.getAttribute('aria-valuemax'));
      await expect(meter).toHaveAttribute('aria-valuenow', String(max - 2));
    }
    await expect(dialog.getByText(/You both moved at once/)).toBeVisible();
    await page.waitForTimeout(700);
    await shot(page, 'tut-3-hit');
    await tutorialLaidOut(page);
    await next.click();

    await expect(dialog.getByRole('heading', { name: 'How you score' })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'tut-4');
    await tutorialLaidOut(page);
    await dialog.getByRole('button', { name: 'Start drafting' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
  });

  test('the forward button alone gets from the first step to the last', async ({ page }) => {
    const api = await mockApi(page, { tutorialDone: false });
    await page.goto('/game.html');
    const dialog = page.getByRole('dialog', { name: 'How to play' });
    // The one button in the sheet's foot: "Next" on every step but the last, where it starts the draft.
    const forward = dialog.locator('.tut-foot').getByRole('button');
    const lesson = dialog.locator('.tut-after');

    // Step 1, nothing tapped: Next keeps a card for the player, shows what happened, then moves on.
    await expect(dialog.getByRole('heading', { name: 'Keep one, give one' })).toBeVisible();
    await expect(forward).toHaveText(/Next/);
    await expect(forward).toBeEnabled();
    await forward.click();
    await expect(dialog.locator('[data-tut-tray="you"] .uc-card')).toBeVisible();
    await expect(dialog.locator('[data-tut-tray="rival"] .uc-card')).toBeVisible();
    await expect(lesson).toHaveAttribute('data-show', '');
    await expect(forward).toBeEnabled();
    await shot(page, 'tut-next-1');
    await tutorialLaidOut(page);
    await expect(dialog.getByRole('heading', { name: 'One card a turn' })).toBeVisible({ timeout: 8000 });

    // Step 2 only reads: Next goes straight on.
    await expect(forward).toBeEnabled();
    await forward.click();
    await expect(dialog.getByRole('heading', { name: 'Play a turn' })).toBeVisible();

    // Step 3, nothing tapped: Next plays Attack for the player; the turn lands, then it moves on.
    await expect(forward).toBeEnabled();
    await forward.click();
    await expect(dialog.locator('.tut-play')).toHaveAttribute('data-played', '');
    for (const [who, name] of [['you', 'Your health'], ['rival', "The Ronin's health"]] as const) {
      const meter = dialog.getByRole('meter', { name });
      await expect(dialog.locator(`.tut-fighter[data-who="${who}"] .tut-float`)).toHaveText('-2', { timeout: 15_000 });
      const max = Number(await meter.getAttribute('aria-valuemax'));
      await expect(meter).toHaveAttribute('aria-valuenow', String(max - 2));
    }
    await expect(lesson).toHaveAttribute('data-show', '');
    await expect(forward).toBeEnabled();
    await shot(page, 'tut-next-3');
    await tutorialLaidOut(page);
    await expect(dialog.getByRole('heading', { name: 'How you score' })).toBeVisible({ timeout: 8000 });

    // Step 4: the same button starts the draft.
    await expect(forward).toHaveText(/Start drafting/);
    await forward.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
    await expect.poll(() => api.tutorialPosts()).toBe(1);
  });

  test('pressing Next again moves on at once instead of waiting', async ({ page }) => {
    test.skip(test.info().project.name !== 'phone', 'one size is enough');
    await mockApi(page, { tutorialDone: false });
    await page.goto('/game.html');
    const dialog = page.getByRole('dialog', { name: 'How to play' });
    const forward = dialog.locator('.tut-foot').getByRole('button');
    await expect(dialog.getByRole('heading', { name: 'Keep one, give one' })).toBeVisible();
    await forward.click();
    const t0 = Date.now();
    await forward.click();
    await expect(dialog.getByRole('heading', { name: 'One card a turn' })).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(1500);
    // No card from the step left behind is still in the air over the next one.
    await page.waitForTimeout(900);
    await expect(page.locator('.fly-ghost')).toHaveCount(0);
  });
});

test('the draft takes three picks; the rival makes its three by itself', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const picks: number[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/pick')) picks.push((r.postDataJSON() as { round: number }).round);
  });
  await mockApi(page);
  await page.goto('/game.html');
  await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'All six rounds' }).getByRole('button')).toHaveCount(6);
  await shot(page, 'draft-start');
  await draftLaidOut(page);

  await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').first().click();
  await shot(page, 'draft-selected');
  await page.getByRole('button', { name: /^Keep / }).click();

  // Round 2 is the rival's: it chooses on its own and says what it kept and what you got.
  await expect(page.getByText(/is choosing/)).toBeVisible();
  await expect(page.getByText(/keeps .+, you get /)).toBeVisible();
  await shot(page, 'draft-rival-beat');
  await expect(page.getByRole('heading', { name: 'Round 3 of 6' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-slot="you-0"] .uc-card')).toBeVisible();
  await expect(page.locator('[data-slot="rival-0"] .uc-card')).toBeVisible();
  await expect(page.locator('[data-slot="you-1"] .uc-card')).toBeVisible();
  await expect(page.locator('[data-slot="rival-1"] .uc-card')).toBeVisible();
  await shot(page, 'draft-mid');
  await draftLaidOut(page);

  await keepOne(page, 1);
  await expect(page.getByRole('heading', { name: 'Round 5 of 6' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Abilities are special moves/)).toBeVisible();
  await shot(page, 'draft-abilities');
  await draftLaidOut(page);
  await keepOne(page, 0);

  await expect(page.getByRole('button', { name: 'Start the duel' })).toBeVisible({ timeout: 15_000 });
  // Three posts, one per pick of yours; the rival's answers come back inside them.
  expect(picks).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('a round in the strip can be looked at and left', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'one size is enough');
  await mockApi(page);
  await page.goto('/game.html');
  await page.getByRole('button', { name: /^Round 4:/ }).click();
  await expect(page.getByRole('heading', { name: 'Round 4 of 6' })).toBeVisible();
  await expect(page.getByText(/will choose here/)).toBeVisible();
  await page.getByRole('button', { name: 'Back to round 1' }).click();
  await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
});

for (const size of [
  { width: 360, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 717, height: 640 }, // Reddit's desktop pop-up
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]) {
  test(`nothing in the draft overlaps or is cut off at ${size.width}x${size.height}`, async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'sizes are set here, one project is enough');
    await page.setViewportSize(size);
    await mockApi(page);
    await page.goto('/game.html');
    await expect(page.getByRole('heading', { name: 'Round 1 of 6' })).toBeVisible();
    await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').first().click();
    await draftLaidOut(page);
    await page.getByRole('button', { name: /^Keep / }).click();
    await expect(page.getByRole('heading', { name: 'Round 3 of 6' })).toBeVisible({ timeout: 10_000 });
    await draftLaidOut(page);
    await keepOne(page, 0);
    await expect(page.getByRole('heading', { name: 'Round 5 of 6' })).toBeVisible({ timeout: 10_000 });
    await draftLaidOut(page);
  });
}
