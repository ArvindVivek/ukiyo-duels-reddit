// Every screen fits at every size: the splash, How to play, the draft, versus, the duel (with its
// dice), the result and its top-10 board, across phones, Reddit's inline and pop-up sizes, tablets
// and desktops at device pixel ratios 1, 2 and 3. On each screen, for every visible piece of text:
// its element does not overflow, the text itself sits inside its nearest box that draws a border
// or a background (measured on the text, not the element, so a label running past its button's
// edges is caught even when the element box fits), the page never scrolls sideways, no button
// sits off screen and every tap target is at least 40 px. Pictures go to FIT_SHOTS when set.
import { expect, test, type Page } from '@playwright/test';
import { draftToVersus } from './draftHelpers';
import { mockApi } from './mockApi';

const SHOTS = process.env.FIT_SHOTS;

// The smallest comfortable tap, in CSS px.
const TAP = 40;

const SIZES = [
  { width: 320, height: 480, dpr: 2 },
  { width: 360, height: 640, dpr: 3 },
  { width: 375, height: 667, dpr: 2 },
  { width: 390, height: 512, dpr: 3 },
  { width: 390, height: 844, dpr: 3 },
  { width: 414, height: 896, dpr: 2 },
  { width: 430, height: 932, dpr: 3 },
  { width: 844, height: 390, dpr: 3 }, // a phone on its side
  { width: 552, height: 512, dpr: 1 }, // Reddit's desktop inline post
  { width: 717, height: 640, dpr: 2 }, // Reddit's desktop pop-up
  { width: 768, height: 1024, dpr: 2 },
  { width: 1280, height: 800, dpr: 1 },
  { width: 1920, height: 1080, dpr: 1 },
];

test.use({ launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } });

/** Every fit problem on the page right now, one line each. */
function audit(page: Page) {
  return page.evaluate((TAP) => {
    const out: string[] = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const name = (e: Element) => {
      const cls = typeof (e as HTMLElement).className === 'string' ? (e as HTMLElement).className.trim().split(/\s+/)[0] : '';
      const text = (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      return `${e.tagName.toLowerCase()}${cls ? '.' + cls : ''} "${text}"`;
    };
    const shown = (e: Element) => {
      for (let a: Element | null = e; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false;
      }
      return true;
    };
    const scrolls = (e: Element) => {
      const s = getComputedStyle(e);
      return /auto|scroll/.test(s.overflowX + s.overflowY);
    };
    const scroller = (e: Element) => {
      for (let a = e.parentElement; a; a = a.parentElement) if (a !== document.documentElement && a !== document.body && scrolls(a)) return a;
      return null;
    };
    const painted = (e: Element) => {
      const s = getComputedStyle(e);
      const bg = s.backgroundColor;
      if (s.backgroundImage !== 'none') return true;
      if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return true;
      return (['Top', 'Right', 'Bottom', 'Left'] as const).some((side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && !/rgba\(.*,\s*0\)$/.test(s.getPropertyValue(`border-${side.toLowerCase()}-color`)));
    };

    if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways by ${document.documentElement.scrollWidth - vw}px`);

    // Hit-testing finds what is painted on top only if everything can be hit: played cards and
    // numbers let taps through (pointer-events: none), and would read as covered by what is under
    // them. Inert parts (the rival's cards while a turn plays) are skipped by hit-testing the same
    // way. Both lifted again at the end of the audit; inert changes nothing that is drawn.
    const hits = document.createElement('style');
    hits.textContent = '* { pointer-events: auto !important; }';
    document.head.append(hits);
    const inert = [...document.querySelectorAll('[inert]')];
    for (const e of inert) e.removeAttribute('inert');

    // A full-screen blocking notice (turn your phone upright) or the how-to-play walkthrough hides
    // everything behind it: only that dialog is judged then.
    const root = [...document.querySelectorAll('[role="alertdialog"][aria-modal="true"], [role="dialog"][aria-modal="true"]')].find(shown) ?? document.body;

    // Text: each non-empty text node, measured as rendered.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const checked = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !(n.textContent ?? '').trim() || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
      if (el.closest('svg') || !shown(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Scrolled out of its scroll box, wholly or in part: the box scrolls to show it, so only
      // text the box shows whole is judged.
      const sc = scroller(el);
      if (sc) {
        const b = sc.getBoundingClientRect();
        if (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1) continue;
      }
      if (!checked.has(el)) {
        checked.add(el);
        const s = getComputedStyle(el);
        // A decoration placed out on purpose (the level chip's gem, a badge) adds to scrollWidth or
        // scrollHeight without any text overflowing, so such an element is judged on its own text
        // instead, against its own box, just below.
        const placed = (x: Element, pseudo?: string) => /absolute|fixed/.test(getComputedStyle(x, pseudo).position) && (!pseudo || getComputedStyle(x, pseudo).content !== 'none');
        const decorated = placed(el, '::before') || placed(el, '::after') || [...el.children].some((c) => placed(c));
        if (s.display !== 'inline' && !scrolls(el) && !decorated) {
          if (el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} overflows its width (${el.scrollWidth} > ${el.clientWidth})`);
          if (el.scrollHeight > el.clientHeight + 1) out.push(`${name(el)} overflows its height (${el.scrollHeight} > ${el.clientHeight})`);
        }
      }
      if (getComputedStyle(el).display !== 'inline') {
        const b = el.getBoundingClientRect();
        // Sideways only: a Range is as tall as the font's ascent and descent, which stands a pixel
        // or two past any line tighter than about 1.3 without a single glyph leaving the box. Height
        // is judged by scrollHeight above and by the painted box below.
        // Judged at layout size: a lifted or zoomed card scales its box and its text alike, so a
        // half-pixel overhang at rest must not count as two once scaled.
        const scale = el instanceof HTMLElement && el.offsetWidth > 0 ? b.width / el.offsetWidth : 1;
        const d = Math.max(b.left - r.left, r.right - b.right) / Math.max(scale, 1);
        if (d > 1) out.push(`text "${(n.textContent ?? '').trim().slice(0, 30)}" stands ${Math.round(d)}px past its own ${name(el)}`);
      }
      let box: Element | null = el;
      while (box && box !== document.body && !painted(box)) box = box.parentElement;
      if (box && box !== document.body) {
        const b = box.getBoundingClientRect();
        const dx = Math.max(b.left - r.left, r.right - b.right);
        const dy = Math.max(b.top - r.top, r.bottom - b.bottom);
        if (dx > 1 || dy > 1) out.push(`text "${(n.textContent ?? '').trim().slice(0, 30)}" spills ${Math.round(Math.max(dx, dy))}px out of ${name(box)}`);
      }
      if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) out.push(`text "${(n.textContent ?? '').trim().slice(0, 30)}" is off screen`);
      // Covered: a box that grew past its row can sit wholly inside its own panel while the next
      // panel paints over it, and a label can run under a sibling bar or past a clip that cuts its
      // last line in half. Every line must show this text's own element or kin at its middle and
      // near its four corners (2px in from the sides, a quarter of the line in from the top and
      // bottom, so the font's empty ascent and descent, which may overlap a neighbor, are not judged).
      const inks = (h: Element): boolean => painted(h) || [...h.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && !!(c.textContent ?? '').trim());
      const own: Element = el;
      let covered: Element | null = null;
      lines: for (const line of range.getClientRects()) {
        if (line.width < 6) continue;
        const xs = [line.left + 2, line.left + line.width / 2, line.right - 2];
        const ys = [line.top + line.height * 0.25, line.top + line.height / 2, line.bottom - line.height * 0.25];
        for (const [x, y] of [[xs[1], ys[1]], [xs[0], ys[0]], [xs[2], ys[0]], [xs[0], ys[2]], [xs[2], ys[2]]] as const) {
          if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
          // From the top down, a see-through box (the turn plate, a layer) covers nothing: the
          // first box that paints, or this text's own element, decides. Its own element missing
          // from the stack altogether means a clip cut the text away there.
          const stack = document.elementsFromPoint(x, y).filter(shown); // a faded-out overlay paints nothing
          const hit: Element | undefined = stack.find((h) => h === own || own.contains(h) || (!h.contains(own) && inks(h)));
          if (!hit || (hit !== el && !el.contains(hit))) {
            covered = hit ?? document.documentElement;
            break lines;
          }
        }
      }
      if (covered) out.push(`text "${(n.textContent ?? '').trim().slice(0, 30)}" ${covered === document.documentElement ? 'is cut away by a clip' : `is covered by ${name(covered)}`}`);
    }

    // Controls: on screen and a full tap.
    for (const e of root.querySelectorAll('button, a[href], input, select, [role="button"], [role="tab"]')) {
      if (!shown(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (!scroller(e) && (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1)) out.push(`${name(e)} sits off screen`);
      if (r.width < TAP - 0.5 || r.height < TAP - 0.5) out.push(`${name(e)} is a ${Math.round(r.width)}x${Math.round(r.height)} tap`);
    }
    hits.remove();
    for (const e of inert) e.setAttribute('inert', '');
    return [...new Set(out)];
  }, TAP);
}

async function check(page: Page, screen: string) {
  // Let entrance animations finish before measuring.
  await page.waitForTimeout(700);
  const vp = page.viewportSize()!;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${screen}--${vp.width}x${vp.height}.png` });
  const problems = await audit(page);
  // One line per screen, so a run over the whole matrix reads as a list of what to fix.
  if (problems.length) console.log(`FIT ${screen} ${vp.width}x${vp.height}: ${problems.join(' | ')}`);
  expect.soft(problems, `${screen} at ${vp.width}x${vp.height}`).toEqual([]);
}

// The check can fail: each planted misfit is reported, and the clean page passes. The first two are
// the Smoke Bomb bug at 390x512: a name whose second line ran under the action bar, and one whose
// second line a clip cut in half.
test('fit check self-test: covered and clipped text fail, clean text passes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one project is enough');
  await page.setViewportSize({ width: 400, height: 400 });
  const label = 'position:absolute;left:20px;width:60px;font:700 14px/1.2 sans-serif;color:#fff;background:#222;padding:2px';
  const bar = 'position:absolute;left:0;right:0;height:40px;background:#444;color:#fff';
  await page.setContent(`<body style="margin:0;background:#000">
    <span id="under" style="${label};top:10px">Smoke Bomb</span>
    <div style="${bar};top:30px"></div>
    <div style="position:absolute;top:120px;left:0;width:200px;height:12px;clip-path:inset(0)">
      <span id="clipped" style="${label};top:0">Hex Doll</span>
    </div>
    <span id="clean" style="${label};top:300px;width:auto">Steel Sword</span>
  </body>`);
  const problems = await audit(page);
  expect(problems.filter((p) => /"Smoke Bomb" is covered by div/.test(p))).toHaveLength(1);
  expect(problems.filter((p) => /"Hex Doll" is cut away by a clip/.test(p))).toHaveLength(1);
  expect(problems.filter((p) => /Steel Sword/.test(p))).toEqual([]);
});

for (const size of SIZES) {
  const landscape = size.width > size.height && size.height < 500;
  test.describe(`fit ${size.width}x${size.height}@${size.dpr}x`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.dpr, hasTouch: size.width < 600 || landscape });
    test.beforeEach(() => {
      test.skip(test.info().project.name !== 'desktop', 'sizes are set here, one project is enough');
    });

    test('splash', async ({ page }) => {
      await mockApi(page);
      await page.goto('/splash.html');
      await expect(page.getByText(/Keep one card, hand them the other/)).toBeVisible();
      await check(page, 'splash');
    });

    if (landscape) {
      test('turn upright notice', async ({ page }) => {
        await mockApi(page);
        await page.goto('/game.html');
        await expect(page.getByText('Turn your phone upright')).toBeVisible();
        await check(page, 'rotate');
      });
      return;
    }

    test('how to play', async ({ page }) => {
      await mockApi(page, { tutorialDone: false });
      await page.goto('/game.html');
      const dialog = page.getByRole('dialog', { name: 'How to play' });
      await expect(dialog).toBeVisible();
      await check(page, 'tut-1');
      await dialog.locator('[data-tut-offer="0"]').getByRole('button').click();
      await check(page, 'tut-1-kept');
      await dialog.getByRole('button', { name: 'Next' }).click();
      await check(page, 'tut-2');
      await dialog.getByRole('button', { name: 'Next' }).click();
      await check(page, 'tut-3');
      await dialog.getByRole('button', { name: /^Attack/ }).click();
      await check(page, 'tut-3-hit');
      await dialog.getByRole('button', { name: 'Next' }).click();
      await check(page, 'tut-4');
    });

    test('draft, versus and the duel with its dice', async ({ page }) => {
      await mockApi(page);
      await page.goto('/game.html');
      await expect(page.getByRole('button', { name: 'Tap a card to choose' })).toBeVisible({ timeout: 15_000 });
      await check(page, 'draft');
      await page.getByRole('group', { name: 'Cards on offer' }).getByRole('button').first().click();
      await check(page, 'draft-picked');
      await page.getByRole('button', { name: /^Keep / }).click();
      await expect(page.getByText(/keeps .+, you get /)).toBeVisible();
      await check(page, 'draft-rival');
      await draftToVersus(page);
      await check(page, 'versus');
      await page.getByRole('group', { name: 'Their hand' }).getByRole('button').nth(1).click();
      await check(page, 'versus-read');

      await page.getByRole('button', { name: 'Start the duel' }).click();
      await expect(page.getByRole('button', { name: 'Pick a move' })).toBeDisabled();
      // A three-to-one stage under four workers can take a while to draw its first frame.
      await expect(page.locator('.duel-loading')).toHaveAttribute('data-done', '', { timeout: 30_000 });
      await check(page, 'duel');
      await page.getByRole('group', { name: 'Moves' }).getByRole('button').first().click();
      await check(page, 'duel-picked');
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(page.locator('.reveal-card .uc-back')).toHaveCount(0, { timeout: 3000 });
      await check(page, 'duel-reveal');
      await page.getByRole('button', { name: 'Skip' }).click();
      await expect(page.getByLabel('Turn 2')).toBeVisible({ timeout: 5000 });
      // A crit card rolls a die for each side.
      await page.getByRole('group', { name: 'Your cards' }).getByRole('button', { name: /crit on/ }).first().click();
      await check(page, 'duel-card');
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(page.locator('.dice-who').first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(150);
      await check(page, 'duel-dice');
    });

    for (const outcome of ['win', 'loss'] as const) {
      test(`result after a ${outcome}, and the board`, async ({ page }) => {
        await mockApi(page, { finished: outcome });
        await page.goto('/game.html');
        await expect(page.getByRole('heading', { name: outcome === 'win' ? 'Victory!' : 'Defeated' })).toBeVisible();
        await page.waitForTimeout(600);
        await check(page, `result-${outcome}`);
        await page.getByRole('tab', { name: "Today's top 10" }).click();
        await expect(page.getByText('u/kintsugi_kat')).toBeVisible();
        await check(page, `board-${outcome}`);
      });
    }
  });
}
