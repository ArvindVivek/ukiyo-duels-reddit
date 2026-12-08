// Records the promo video's frames: the real game, run inside a themed feed page (stage.html), captured with Chrome's
// screencast (Page.startScreencast) at 2x device pixels, so text and the WebGL stage stay crisp. Run it with `npm run video`.
//
// It writes, under test-results/video/: frames/*.jpg, frames.json (each frame's time), events.json (what happened and
// when, for the sound effects) and the config's own meta. tools/make-video.mjs turns those into demo.mp4.
// Copied from Stud Swap's pipeline. Ukiyo's changes: /api is the e2e mock (tests/e2e/mockApi.ts, the real shared rules),
// and the game plays no audio of its own, so the moments that would have sound (a die landing, a blow, the victory
// title) are read from the game's own DOM as they happen and logged for make-video's synthesized effects.
// Runs under jiti (`npm run video:capture`): the shared rules use extensionless imports, which plain node cannot load.
import { chromium, type Frame, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockApi, type MockOptions } from '../mockApi';
import { config } from './video.config';

export type EventRecord = { t: number; type: string; data?: Record<string, number | string> };
export type Cut = { from: number; to: number };

/** What a beat script may do. Times are milliseconds; the recording is real time, so a wait is on screen. */
export type Helpers = {
  page: Page;
  /** The game's own frame, for evaluate(). */
  game: Frame;
  /** The game's frame, for role-based locators. */
  ui: FrameLocator;
  wait(ms: number): Promise<void>;
  /** Shows a caption (7 words at most) in the panel; null clears it. */
  caption(text: string | null): Promise<void>;
  /** Marks the start of a beat. The contact sheet takes its frame `sample` seconds later (captions need a moment to fade in). */
  beat(name: string, sample?: number): void;
  /** Starts a jump cut: all that happens until the returned function is called is left out of the video and its sound. */
  cut(): () => void;
  /** Moves the pointer to the target, ripples, logs a `type` event, then taps it for real. */
  tap(target: Locator, type?: string): Promise<void>;
  /** The pointer and ripple only, for a tap the stage answers itself (opening the post). */
  press(target: Locator, type?: string): Promise<void>;
  /** Logs an event for the sound effects (type names map to sounds in the config). */
  log(type: string, data?: Record<string, number | string>): void;
  /** Calls a function on the stage page (stage.html's window.stage). */
  stage(fn: string, ...args: unknown[]): Promise<void>;
};

export type SfxRule = {
  /** Sounds make-video synthesizes (see SFX there), taken in turn. */
  files: string[];
  /** 0 to 1. */
  volume: number;
  /** Seconds after the logged time; negative to lead in (a dice rattle ends on the landing). */
  delay?: number;
  /** Raise the pitch by this many semitones (a number in the event's data named `semi` adds to it). */
  semi?: number;
};

export type VideoConfig = {
  slug: string;
  name: string;
  pitch: string;
  sub: string;
  user: string;
  postTitle: string;
  postUrl: string;
  /** The inline post (in the feed card) and the expanded game, as addresses in the built client. */
  inlineUrl: string;
  gameUrl: string;
  /** The title card's live view (defaults to the inline post). */
  shotUrl?: string;
  accent: string;
  /** The accent as r, g, b, for the soft glow behind the stage. */
  glow: string;
  outroLine: string;
  outroBy: string;
  /** What the mocked /api answers: honest, with no invented players. */
  api: MockOptions;
  sfx: Record<string, SfxRule>;
  /** One line for docs/media/CREDITS.md about where the effects come from. */
  sfxCredit: string;
  music: { bpm: number; root: number; seed: number; mood: 'koto' };
  youtube: { title: string; description: string; tags: string[] };
  beats(h: Helpers): Promise<void>;
};

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const DIST = join(ROOT, 'dist/client/');
const OUT = join(ROOT, 'test-results/video/');
// The e2e port: never run this while the e2e suite is running.
const PORT = Number(process.env.VIDEO_PORT ?? 4541);
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json', '.txt': 'text/plain', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.svg': 'image/svg+xml',
};

function serve() {
  const stage = readFileSync(fileURLToPath(new URL('./stage.html', import.meta.url)));
  return createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^([/\\])+/, '');
    if (path.includes('..')) return void res.writeHead(400).end();
    if (path === 'stage.html') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end(stage);
    try {
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(join(DIST, path || 'game.html')));
    } catch {
      res.writeHead(404).end('not found');
    }
  }).listen(PORT);
}

/** Runs in every frame; only the expanded game (the frame named "game") watches. Each new die label, damage number and
 *  victory title is reported with the page's own clock, the clock the screencast stamps its frames with. */
function watchGame() {
  if (window.name !== 'game') return;
  const log = (type: string, ms: number, data?: Record<string, string>) =>
    void (window as unknown as { __vlog(type: string, ms: number, data?: Record<string, string>): Promise<void> }).__vlog(type, ms, data);
  const seen = new WeakSet<Element>();
  const look = (el: Element) => {
    if (seen.has(el)) return;
    seen.add(el);
    if (el.matches('.dice-who')) log('dice', Date.now(), { side: el.getAttribute('data-side') ?? '' });
    else if (el.parentElement?.matches('.dn-lane')) {
      const text = el.textContent ?? '';
      if (/[-−]\s*\d/.test(text)) log('hit', Date.now(), { side: el.parentElement.getAttribute('data-side') ?? '' });
    } else if (el.matches('.duel-title') && /victory|flawless/i.test(el.textContent ?? '')) log('win', Date.now());
  };
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n instanceof Element) [n, ...n.querySelectorAll('.dice-who, .dn-lane > *, .duel-title')].forEach(look);
  }).observe(document, { childList: true, subtree: true });
}

async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'frames'), { recursive: true });
  const server = serve();
  const browser = await chromium.launch();
  // A 1920x1080 window at 2x device pixels: everything is drawn at 3840x2160 and the screencast brings it down to
  // 1920x1080, so edges and text are sharp.
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const events: EventRecord[] = [];
  const beats: { t: number; name: string; sample: number }[] = [];
  const cuts: Cut[] = [];
  let t0 = 0;
  const now = () => Date.now() / 1000 - t0;
  const failures: string[] = [];
  page.on('pageerror', (e) => failures.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') failures.push(`console: ${m.text()}`);
  });

  await ctx.exposeBinding('__vlog', (_src, type: string, ms: number, data?: Record<string, string>) => {
    if (t0) events.push({ t: ms / 1000 - t0, type, data });
  });
  await ctx.addInitScript(watchGame);
  await mockApi(page, config.api);

  await page.goto(`http://localhost:${PORT}/stage.html`);
  await page.evaluate((c) => (window as unknown as { stage: { init(c: unknown): void } }).stage.init(c), {
    name: config.name, pitch: config.pitch, sub: config.sub, user: config.user, postTitle: config.postTitle,
    inlineUrl: config.inlineUrl, gameUrl: config.gameUrl, shotUrl: config.shotUrl, accent: config.accent, glow: config.glow, outroLine: config.outroLine, outroBy: config.outroBy,
  });
  const ui = page.frameLocator('#game');
  await ui.getByRole('button', { name: 'Tap a card to choose' }).waitFor({ timeout: 20000 });
  await page.frameLocator('#inline').getByRole('button').first().waitFor({ timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  const game = page.frame({ name: 'game' })!;

  // the screencast: every frame is kept with its own time
  const cdp = await ctx.newCDPSession(page);
  const frames: { file: string; ts: number }[] = [];
  cdp.on('Page.screencastFrame', (f) => {
    const file = `frames/${String(frames.length).padStart(6, '0')}.jpg`;
    writeFileSync(join(OUT, file), Buffer.from(f.data, 'base64'));
    frames.push({ file, ts: f.metadata.timestamp ?? Date.now() / 1000 });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId });
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  // a first change makes the first frame: the stage's own title card
  await page.evaluate(() => (window as unknown as { stage: { intro(on: boolean): void } }).stage.intro(true));
  while (!frames.length) await page.waitForTimeout(20);
  t0 = frames[0]!.ts;

  const point = async (target: Locator, type: string) => {
    const box = await target.boundingBox();
    if (!box) throw new Error('nothing to tap');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await h.stage('cursor', x, y);
    await page.waitForTimeout(520);
    await h.stage('ripple', x, y);
    events.push({ t: now(), type });
  };
  const h: Helpers = {
    page, game, ui,
    wait: (ms) => page.waitForTimeout(ms),
    caption: async (text) => {
      if (text && text.trim().split(/\s+/).length > 7) throw new Error(`caption over 7 words: ${text}`);
      await page.evaluate((c) => (window as unknown as { stage: { caption(c: string | null): void } }).stage.caption(c), text);
    },
    beat: (name, sample = 1.2) => void beats.push({ t: now(), name, sample }),
    cut: () => {
      const from = now();
      return () => void cuts.push({ from, to: now() });
    },
    log: (type, data) => void events.push({ t: now(), type, data }),
    stage: async (fn, ...args) => {
      await page.evaluate(([f, a]) => (window as unknown as { stage: Record<string, (...x: unknown[]) => void> }).stage[f as string]!(...(a as unknown[])), [fn, args] as const);
    },
    tap: async (target, type = 'tap') => {
      await point(target, type);
      await target.click();
    },
    press: (target, type = 'tap') => point(target, type),
  };

  await config.beats(h);

  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await browser.close();
  server.close();
  events.sort((a, b) => a.t - b.t);
  writeFileSync(join(OUT, 'frames.json'), JSON.stringify({ t0, end, frames }));
  writeFileSync(join(OUT, 'events.json'), JSON.stringify({ events, beats, cuts, duration: end - t0 }, null, 1));
  writeFileSync(join(OUT, 'config.json'), JSON.stringify({ ...config, beats: undefined }, null, 1));
  console.log(`captured ${frames.length} frames over ${(end - t0).toFixed(1)} s, ${events.length} events`);
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
