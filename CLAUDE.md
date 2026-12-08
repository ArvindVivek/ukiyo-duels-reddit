# Ukiyo Duels (Reddit Game of the Day 2026)

Devvit Web 0.15.6 app `ukiyo-duels` (React, three.js), live on r/UkiyoDuels. `AGENTS.md` is the Devvit template's guide; this file is the operating manual.

## Status

- Installed on r/UkiyoDuels: 0.0.9 (`devvit list installs`).
- Gate at 0.0.9: `tsc --build` clean, ESLint clean, Vitest 58/58, Playwright serial (`--workers=1`) 144 passed, 0 failed, 324 skipped by project (21.5 min).
- Demo film: `docs/media/demo.mp4` (`npm run video`), YouTube sheet `docs/media/YOUTUBE.md`.

## Gate

`npm run test:types`, `npm run lint`, `npm run test:unit`, then `E2E_PORT=4541 npm run test:e2e -- --workers=1` (builds first; about 21 min). Projects: phone 390x844@3, small 360x640@2, popup 717x640@2, desktop 1280x800@1; each spec skips the projects it does not apply to.

`tests/e2e/fit.spec.ts` (desktop project) runs every screen across the size matrix (320x480 to 1920x1080) and checks that each text fits its box, sits on screen, and is not covered or clipped by another painted element. Its self-test proves the covered/clipped detection. Set `FIT_SHOTS=<dir>` to save a shot per screen and size. Fix a misfit at its cause, never with `overflow: hidden`.

## Rules

- Never `devvit publish` or `npm run launch`. `npm run upload`, then `npm run install-sub -- UkiyoDuels`.
- Never edit `src/shared/engine/**`.
- E2E port 4541 (`E2E_PORT`), video port `VIDEO_PORT`. Free a port by its PID (`lsof -ti tcp:4541`), never `pkill` by name: other game repos run the same server script.
- Technical errors go to the console only.

## Gotchas (with causes)

- The duel HUD bands (`.duel-top`, `.duel-band`, `.duel-bottom`) and the reveal tags and names grow on big windows by `zoom: var(--ui)` (`uiScale` in `src/client/layout.ts`, 1 to 1.6). Chrome's standardized CSS zoom multiplies `vw`/`dvh` used inside a zoomed element by the zoom, so HUD sizes must use `var(--vw)`/`var(--vh)` (`100vw / --ui`, set on `.screen.duel`), never raw `vw`/`dvh`, or they grow twice. `getBoundingClientRect` returns the zoomed (visual) box.
- The fit check's overlap test uses `document.elementsFromPoint`, which skips `inert` elements and `pointer-events: none`. During a duel the tiles and hand are `inert`, so the audit must lift `inert` (and the pointer-events style) before hit-testing and restore it after, or covered text there passes unseen. It filters the stack by "shown" so a faded overlay (`.duel-loading`) does not count as a cover.
- Sample each text line at its center and its four corners: the middle alone missed "Smoke Bomb" wrapping to a second line that the caption bar cut in half (390x512).
