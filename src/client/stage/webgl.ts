// Can this browser draw the 3D stage? Three-free, so the duel screen can ask before it fetches the
// stage chunk, and skip that download entirely on a device that would only show the 2D fallback.
let webglChecked: boolean | null = null;

/** Warm the stage chunk early (game.tsx calls this on the versus screen), so the duel opens on the 3D stage. */
export function preloadStage(): void {
  if (hasWebGL()) void import('./BattleStage');
}

/** Checked once; the probe context is released at once. */
export function hasWebGL(): boolean {
  if (webglChecked === null) {
    let ok = false;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      ok = gl !== null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (err) {
      console.error('[stage] WebGL probe failed', err);
    }
    if (!ok) console.error('[stage] WebGL is not available; showing the 2D duel');
    webglChecked = ok;
  }
  return webglChecked;
}
