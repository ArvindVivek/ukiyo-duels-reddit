// A card flying from where it is to where it lands: a copy of the source element, fixed over the
// page, arcs to the target's box and fades as the target fills in. Plain DOM and the Web Animations
// API, so the draft's hands get their gain animated without a second React tree.

export type Flight = { done: Promise<void>; cancel: () => void };

/** How long one card is in the air (ms): long enough to follow with the eye, short enough to keep the pace. */
export const FLY_MS = 620;

function reduced(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Flies a copy of `from` onto `to`. Resolves at once when either is missing (nothing to show). */
export function flyTo(from: Element | null, to: Element | null, opts: { delay?: number; lift?: number } = {}): Flight {
  if (!from || !to) return { done: Promise.resolve(), cancel: () => undefined };
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const ghost = from.cloneNode(true);
  if (!(ghost instanceof HTMLElement)) return { done: Promise.resolve(), cancel: () => undefined };
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('fly-ghost');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    margin: '0',
    zIndex: '60',
    pointerEvents: 'none',
    transformOrigin: '0 0',
  });
  document.body.appendChild(ghost);

  // Land centered on the target, scaled to its width.
  const s = b.width / Math.max(1, a.width);
  const dx = b.left + b.width / 2 - (a.left + (a.width * s) / 2);
  const dy = b.top + b.height / 2 - (a.top + (a.height * s) / 2);
  const lift = opts.lift ?? -24;
  const anim = ghost.animate(
    [
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + lift}px) scale(${(1 + s) / 2 + 0.06})`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 1, offset: 0.88 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 },
    ],
    { duration: reduced() ? 1 : FLY_MS, delay: reduced() ? 0 : (opts.delay ?? 0), easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' },
  );
  const done = anim.finished.then(
    () => ghost.remove(),
    () => ghost.remove(),
  );
  return {
    done,
    cancel: () => {
      anim.cancel();
      ghost.remove();
    },
  };
}
