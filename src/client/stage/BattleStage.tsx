// The 3D battle stage, ported from the source app: the default export the duel screen lazy-loads
// with React.lazy, so three.js stays out of the splash and the main chunk. It fills its parent box. The page owns the frame loop that
// ticks the Playback; this only reads the playback clock and listens to its cues (StageModel), so
// the stage and the DOM HUD can never drift apart.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { HalfFloatType, type Scene, type WebGLRenderer } from "three";
import { GEAR_SLOTS, NO_DYES, gearIn, type Gear } from "../../shared/engine/content/cosmetics";
import type { CaptureKoPrint, Quality, StageProps } from "./contracts";
import { renderKoPrint, toPng } from "./koPrint";
import { FinishEffect } from "./post";
import { StageRuntime } from "./runtime";
import { StageBackdrop, StageBoundary, StageFallback } from "./StageBoundary";
import { loadsSettled } from "./glb";
import { hasWebGL } from "./webgl";

/** Pixel ratio range per quality: crisp on a retina screen at high, cheap on low. */
const DPR: Record<Quality, [number, number]> = { low: [1, 1], medium: [1, 1.5], high: [1, 2] };

/** Gear by value, every slot spelled out, so a fresh object with the same parts is no change. */
const gearKey = (g: Gear | undefined) => GEAR_SLOTS.map((s) => gearIn(g, s)).join();

const noSubscribe = () => () => {};

/** How long a capture asked for during the knockout waits for the blow's print before drawing what is on screen. */
const KO_WAIT_MS = 4000;

/** Draw the KO Print from this frame's scene through the print's own camera, as a PNG; null (logged) on any failure. */
async function printOf(gl: WebGLRenderer, scene: Scene, r: StageRuntime): Promise<Blob | null> {
  try {
    // The print camera is square, so the live aspect is 1: printFov leaves its lens as it is.
    const blob = await toPng(await r.forPrint((camera) => renderKoPrint(gl, scene, camera, 1)));
    if (!blob) throw new Error("the browser made no PNG");
    return blob;
  } catch (err) {
    console.error("[stage] KO Print capture failed", err);
    return null;
  }
}

export default function BattleStage(props: StageProps) {
  // null on the server and the first client paint; the probe needs a document.
  const webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => null);
  const [lost, setLost] = useState(false);
  // The painted fallback is as ready as it gets: tell the duel so it lifts its loader.
  const fallback = webgl === false || lost;
  const onReadyRef = useRef(props.onReady);
  useEffect(() => {
    onReadyRef.current = props.onReady;
  });
  useEffect(() => {
    if (fallback) onReadyRef.current?.();
  }, [fallback]);
  if (webgl === null) return <StageBackdrop />;
  if (!webgl || lost) return <StageFallback />;
  return (
    <StageBoundary>
      <Canvas
        dpr={DPR[props.quality]}
        flat
        gl={{ antialias: true, powerPreference: "high-performance" }}
        fallback={<StageFallback />}
        aria-hidden
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            console.error("[stage] the WebGL context was lost");
            setLost(true);
          });
        }}
      >
        <Stage {...props} />
      </Canvas>
    </StageBoundary>
  );
}

function Stage(props: StageProps) {
  const { arena, playback, pose, quality, reducedMotion } = props;
  const near = props.fighters.near.wanderer;
  const far = props.fighters.far.wanderer;
  const scene = useThree((s) => s.scene);
  const set = useThree((s) => s.set);
  const get = useThree((s) => s.get);
  const gl = useThree((s) => s.gl);
  const rt = useRef<StageRuntime | null>(null);
  const latest = useRef(props);
  const [drawn, setDrawn] = useState(false);
  // The KO Print kept at the knockout blow (runtime.koPrintDue), as its PNG on the way.
  const kept = useRef<Promise<Blob | null> | null>(null);

  useEffect(() => {
    latest.current = props;
  });

  // One runtime per mounted canvas. Later prop changes go through the effects below.
  useEffect(() => {
    const p = latest.current;
    const r = new StageRuntime(scene, {
      arena: p.arena,
      wanderers: { near: p.fighters.near.wanderer, far: p.fighters.far.wanderer },
      dyes: { near: p.fighters.near.dyes ?? NO_DYES, far: p.fighters.far.dyes ?? NO_DYES },
      gear: { near: p.fighters.near.gear ?? {}, far: p.fighters.far.gear ?? {} },
      quality: p.quality,
      reducedMotion: p.reducedMotion,
      rest: p.pose,
    });
    r.setPlayback(p.playback);
    r.setClear(p.clear);
    r.setView(p.view);
    if (p.statuses) r.setStatuses(p.statuses);
    rt.current = r;
    const before = get().camera;
    set({ camera: r.camera });
    return () => {
      set({ camera: before });
      r.dispose();
      rt.current = null;
    };
  }, [scene, set, get]);

  useEffect(() => rt.current?.setPlayback(playback), [playback]);
  useEffect(() => rt.current?.setRest({ near: pose.near, far: pose.far }), [pose.near, pose.far]);
  useEffect(() => rt.current?.setWanderer("near", near), [near]);
  useEffect(() => rt.current?.setWanderer("far", far), [far]);
  // Keyed by value: a fresh array with the same dyes must not touch the fighter.
  const nearDyes = (props.fighters.near.dyes ?? NO_DYES).join();
  const farDyes = (props.fighters.far.dyes ?? NO_DYES).join();
  useEffect(() => rt.current?.setDyes("near", latest.current.fighters.near.dyes ?? NO_DYES), [nearDyes]);
  useEffect(() => rt.current?.setDyes("far", latest.current.fighters.far.dyes ?? NO_DYES), [farDyes]);
  const nearGear = gearKey(props.fighters.near.gear);
  const farGear = gearKey(props.fighters.far.gear);
  useEffect(() => rt.current?.setGear("near", latest.current.fighters.near.gear ?? {}), [nearGear]);
  useEffect(() => rt.current?.setGear("far", latest.current.fighters.far.gear ?? {}), [farGear]);
  useEffect(() => rt.current?.setArena(arena), [arena]);
  useEffect(() => rt.current?.setQuality(quality), [quality]);
  useEffect(() => rt.current?.setReducedMotion(reducedMotion), [reducedMotion]);
  const clearTop = props.clear?.top;
  const clearBottom = props.clear?.bottom;
  useEffect(() => rt.current?.setClear(clearTop === undefined || clearBottom === undefined ? undefined : { top: clearTop, bottom: clearBottom }), [clearTop, clearBottom]);

  useEffect(() => rt.current?.setView(props.view), [props.view]);
  // Keyed by value. Absent while a turn plays: the stage keeps its set and that turn's status cues.
  const statusKey = props.statuses ? `${props.statuses.near.join()}|${props.statuses.far.join()}` : null;
  useEffect(() => {
    const st = latest.current.statuses;
    if (statusKey !== null && st) rt.current?.setStatuses(st);
  }, [statusKey]);
  // A new emote object is a new send (FanHandle.pose keeps its identity until then): strike it once.
  const emote = props.emote ?? null;
  useEffect(() => {
    if (emote) rt.current?.emote(emote.side, emote.id);
  }, [emote]);

  useFrame((state, delta) => {
    const r = rt.current;
    const aspect = state.size.width / Math.max(1, state.size.height);
    r?.frame(delta * 1000, state.clock.elapsedTime, aspect);
    if (!drawn && r) setDrawn(true);
    // Once a match, on the frame the knockout blow is at its peak: one extra offscreen render, whose
    // readback lands a few frames later without stalling this one.
    if (r?.koPrintDue()) kept.current = printOf(gl, scene, r);
  });

  // Ready once it has drawn and every model it asked for is in (or refused), plus two frames so a
  // fighter or arena that just arrived is worn before the duel lifts its loader: no graybox flash.
  useEffect(() => {
    if (!drawn) return;
    let live = true;
    void loadsSettled().then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (live) latest.current.onReady?.();
        }),
      ),
    );
    return () => {
      live = false;
    };
  }, [drawn]);

  // The KO Print is offered once the stage has drawn, and withdrawn when it goes. It hands over the
  // print kept at the knockout blow, waiting for it if the blow is still to come, and otherwise (a
  // forfeit, a decision on time, a skipped turn) draws the frame on screen now. The callback is read
  // through `latest`, so a parent passing a new function each render does not re-offer it.
  useEffect(() => {
    if (!drawn) return;
    const capture: CaptureKoPrint = async () => {
      for (let waited = 0; !kept.current && rt.current?.koPrintPending() && waited < KO_WAIT_MS; waited += 50) await new Promise((done) => setTimeout(done, 50));
      const blow = kept.current ? await kept.current : null;
      if (blow) return blow;
      const r = rt.current;
      if (!r) {
        console.error("[stage] KO Print capture failed: the stage has been taken down");
        return null;
      }
      return printOf(gl, scene, r);
    };
    const offer = latest;
    offer.current.onKoPrintReady?.(capture);
    return () => offer.current.onKoPrintReady?.(null);
  }, [drawn, gl, scene]);

  return quality === "low" ? null : <Post runtime={rt} quality={quality} />;
}

/** A landscape canvas's bloom: 60% of the strength and a tighter spread (0.7 on a phone). */
const WIDE_BLOOM = { intensity: 0.6, radius: 0.5 };

/**
 * Bloom on the effects only (the lit scene stays under the threshold), then the clean finish, with
 * the crit cut scene's grade, impact frame and kick fed from the model each frame. The composer draws
 * the scene off screen, where the canvas's own antialias does not reach, so it multisamples itself:
 * 4 samples on medium as on high, or every outline and silhouette shows stair-step edges (phone GPUs
 * resolve MSAA in tile memory, so it costs little).
 */
function Post({ runtime, quality }: { runtime: { readonly current: StageRuntime | null }; quality: Quality }) {
  const finish = useMemo(() => new FinishEffect(), []);
  // The mip blur spreads by a share of the canvas, so on a landscape screen the knockout's ring and
  // flash glowed across a third of it: softer and tighter there (WIDE_BLOOM), a phone's look unchanged.
  const wide = useThree((s) => s.size.width > s.size.height * 1.2);
  useFrame(() => {
    const r = runtime.current;
    if (!r) return;
    finish.setWash(r.model.wash());
    finish.setImpact(r.model.impact());
    finish.setKick(r.model.kick());
    finish.setGrade(r.model.grade);
  });
  return (
    <EffectComposer frameBufferType={HalfFloatType} multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.15} intensity={(quality === "high" ? 1.1 : 0.9) * (wide ? WIDE_BLOOM.intensity : 1)} radius={wide ? WIDE_BLOOM.radius : 0.7} />
      <primitive object={finish} />
    </EffectComposer>
  );
}
