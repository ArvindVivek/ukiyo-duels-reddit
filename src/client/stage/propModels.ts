// A graybox model for every PropClass (client/contracts.ts), built from primitives. Which card is
// which prop is client/three/props.ts; this file only draws the families.
//
// HAND FRAME: each model is built with its grip at the origin of the hand socket. With the arm
// hanging, hand-local +z points the way the fighter faces and -y points down past the fingers, so:
//   blades, hafts and bow staves run along +z (a raised sword arm points them up and forward);
//   round shields and the charm mirror face -y (a guard arm raised forward turns them to face out);
//   the crossbow stock runs along -y (the straight shooting arm aims it).
// Cups, bowls, bottles and food are built upright and tipped by `TIP`, so the drink and eat clips
// (hand about 2.7 rad forward) carry them upright to the mouth. Tower and plank shields are
// "upright": the stage keeps them standing in the fighter's frame wherever the hand goes.
import { Group, type Material } from "three";
import type { PropClass } from "./contracts";
import { PIGMENT } from "./palette";
import { geo, part } from "./parts";
import { sharedToon } from "./toon";

export type PropMount = "hand" | "upright" | "tip";

export interface PropInfo {
  hand: "R" | "L";
  mount: PropMount;
  /** Gone from the hand once the clip that used it ends (eaten, drunk, read, rolled). */
  consumed: boolean;
}

/** The hand angle the drink and eat clips raise a cup to, undone so the cup stands up there. */
export const TIP = 2.7;

export const PROP_INFO: Readonly<Record<PropClass, PropInfo>> = {
  blade: { hand: "R", mount: "hand", consumed: false },
  heavy: { hand: "R", mount: "hand", consumed: false },
  polearm: { hand: "R", mount: "hand", consumed: false },
  dagger: { hand: "R", mount: "hand", consumed: false },
  bow: { hand: "L", mount: "hand", consumed: false },
  crossbow: { hand: "L", mount: "hand", consumed: false },
  thrown: { hand: "R", mount: "hand", consumed: true },
  whip: { hand: "R", mount: "hand", consumed: false },
  "shield-round": { hand: "L", mount: "hand", consumed: false },
  "shield-tower": { hand: "L", mount: "upright", consumed: false },
  "shield-plank": { hand: "L", mount: "upright", consumed: false },
  cup: { hand: "R", mount: "tip", consumed: true },
  bowl: { hand: "R", mount: "tip", consumed: true },
  bottle: { hand: "R", mount: "tip", consumed: true },
  food: { hand: "R", mount: "tip", consumed: true },
  charm: { hand: "R", mount: "hand", consumed: true },
  scroll: { hand: "R", mount: "hand", consumed: true },
  dice: { hand: "R", mount: "hand", consumed: true },
};

type Paint = (hex: string) => Material;

const HALF_PI = Math.PI / 2;

const BUILD: Record<PropClass, (g: Group, p: Paint) => void> = {
  blade(g, p) {
    // Katana: wrapped grip, gold tsuba, a long pale blade with a faint curve (two segments).
    part(g, geo.cyl(0.018, 0.018, 0.24, 6), p(PIGMENT.sumi), { pos: [0, 0, 0.03], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.05, 0.05, 0.014, 10), p(PIGMENT.gold), { pos: [0, 0, 0.16], rot: [HALF_PI, 0, 0] });
    part(g, geo.box(0.01, 0.032, 0.44), p(PIGMENT.white), { pos: [0, 0, 0.39] });
    part(g, geo.box(0.01, 0.03, 0.36), p(PIGMENT.white), { pos: [0, 0.016, 0.78], rot: [-0.09, 0, 0] });
  },
  heavy(g, p) {
    // Kanabo: a dark haft swelling into an iron-banded club.
    part(g, geo.cyl(0.024, 0.024, 0.34, 6), p(PIGMENT.woodDark), { pos: [0, 0, 0.06], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.085, 0.045, 0.6, 8), p(PIGMENT.sumiSoft), { pos: [0, 0, 0.52], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.09, 0.09, 0.04, 8), p(PIGMENT.ash), { pos: [0, 0, 0.66], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.075, 0.075, 0.04, 8), p(PIGMENT.ash), { pos: [0, 0, 0.4], rot: [HALF_PI, 0, 0] });
  },
  polearm(g, p) {
    // Yari: a long shaft held a third of the way up, a leaf blade and a red tassel.
    part(g, geo.cyl(0.016, 0.016, 1.9, 6), p(PIGMENT.wood), { pos: [0, 0, 0.35], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.03, 0.022, 0.06, 6), p(PIGMENT.sumi), { pos: [0, 0, 1.31], rot: [HALF_PI, 0, 0] });
    part(g, geo.gem(0.05), p(PIGMENT.white), { pos: [0, 0, 1.46], scale: [0.35, 0.6, 2.6] });
    part(g, geo.cone(0.045, 0.12, 6), p(PIGMENT.vermilion), { pos: [0, -0.06, 1.28], rot: [Math.PI, 0, 0] });
  },
  dagger(g, p) {
    part(g, geo.cyl(0.017, 0.017, 0.13, 6), p(PIGMENT.sumi), { pos: [0, 0, 0.01], rot: [HALF_PI, 0, 0] });
    part(g, geo.box(0.06, 0.03, 0.02), p(PIGMENT.gold), { pos: [0, 0, 0.085] });
    part(g, geo.gem(0.04), p(PIGMENT.white), { pos: [0, 0, 0.21], scale: [0.25, 0.55, 3.2] });
  },
  bow(g, p) {
    // Yumi: a tall arc whose middle is the grip, bulging toward the target (-y), string behind.
    const R = 0.78;
    const half = 0.95;
    part(g, geo.torus(R, 0.014, 4, 14, half * 2), p(PIGMENT.woodDark), { pos: [0, R, 0.05], rot: [0, HALF_PI, -HALF_PI - half] });
    part(g, geo.cyl(0.004, 0.004, R * Math.sin(half) * 2, 3), p(PIGMENT.washi), { pos: [0, R - R * Math.cos(half), 0.05], rot: [HALF_PI, 0, 0], ink: false });
    part(g, geo.cyl(0.024, 0.024, 0.1, 6), p(PIGMENT.vermilion), { pos: [0, 0, 0.05], rot: [HALF_PI, 0, 0] });
  },
  crossbow(g, p) {
    // The stock points down the shooting arm (-y); the prod spans left-right at its front.
    part(g, geo.box(0.05, 0.56, 0.06), p(PIGMENT.wood), { pos: [0, -0.2, 0.02] });
    part(g, geo.torus(0.24, 0.014, 4, 10, 2.0), p(PIGMENT.sumiSoft), { pos: [0, -0.24, 0.05], rot: [0, 0, -HALF_PI - 1.0] });
    part(g, geo.box(0.02, 0.3, 0.02), p(PIGMENT.ash), { pos: [0, -0.3, 0.065] });
  },
  thrown(g, p) {
    // Kunai: a ring pommel, a short wrapped grip, a diamond blade.
    part(g, geo.torus(0.028, 0.008, 4, 8), p(PIGMENT.sumiSoft), { pos: [0, 0, -0.08], rot: [0, HALF_PI, 0] });
    part(g, geo.cyl(0.013, 0.013, 0.1, 5), p(PIGMENT.sumi), { pos: [0, 0, 0], rot: [HALF_PI, 0, 0] });
    part(g, geo.gem(0.04), p(PIGMENT.ash), { pos: [0, 0, 0.12], scale: [0.6, 0.25, 2.2] });
  },
  whip(g, p) {
    // A stiff grip and a lash that droops in three links.
    part(g, geo.cyl(0.02, 0.02, 0.22, 6), p(PIGMENT.woodDark), { pos: [0, 0, 0.04], rot: [HALF_PI, 0, 0] });
    part(g, geo.cyl(0.012, 0.012, 0.36, 4), p(PIGMENT.furDark), { pos: [0, -0.06, 0.32], rot: [HALF_PI - 0.35, 0, 0] });
    part(g, geo.cyl(0.009, 0.009, 0.36, 4), p(PIGMENT.furDark), { pos: [0, -0.25, 0.6], rot: [HALF_PI - 0.85, 0, 0] });
    part(g, geo.cyl(0.006, 0.006, 0.32, 4), p(PIGMENT.furDark), { pos: [0, -0.52, 0.76], rot: [HALF_PI - 1.4, 0, 0] });
  },
  "shield-round"(g, p) {
    // Lacquered round shield on the forearm: vermilion face, gold rim and boss.
    part(g, geo.cyl(0.29, 0.29, 0.035, 14), p(PIGMENT.vermilion), { pos: [0, -0.06, 0.02] });
    part(g, geo.torus(0.29, 0.02, 4, 16), p(PIGMENT.gold), { pos: [0, -0.06, 0.02], rot: [HALF_PI, 0, 0] });
    part(g, geo.dome(0.07, 8, 3), p(PIGMENT.gold), { pos: [0, -0.077, 0.02], rot: [Math.PI, 0, 0] });
  },
  "shield-tower"(g, p) {
    // Standing pavise in the fighter's frame: tall, faced forward (+z), painted with a seal band.
    part(g, geo.box(0.58, 1.0, 0.05), p(PIGMENT.prussian), { pos: [0, -0.25, 0.16] });
    part(g, geo.box(0.6, 0.12, 0.06), p(PIGMENT.vermilion), { pos: [0, 0.0, 0.165] });
    part(g, geo.box(0.6, 0.05, 0.06), p(PIGMENT.gold), { pos: [0, -0.7, 0.165] });
  },
  "shield-plank"(g, p) {
    // A door plank held up in front: pale boards, two dark cross battens.
    part(g, geo.box(0.5, 0.8, 0.04), p(PIGMENT.woodPale), { pos: [0, -0.02, 0.14] });
    part(g, geo.box(0.54, 0.07, 0.05), p(PIGMENT.woodDark), { pos: [0, 0.22, 0.13] });
    part(g, geo.box(0.54, 0.07, 0.05), p(PIGMENT.woodDark), { pos: [0, -0.26, 0.13] });
  },
  cup(g, p) {
    part(g, geo.cyl(0.045, 0.036, 0.075, 10), p(PIGMENT.washi), { pos: [0, 0.03, 0.04] });
    part(g, geo.cyl(0.047, 0.047, 0.02, 10), p(PIGMENT.prussian), { pos: [0, 0.045, 0.04] });
  },
  bowl(g, p) {
    part(g, geo.cyl(0.08, 0.04, 0.06, 12), p(PIGMENT.vermilionDeep), { pos: [0, 0.02, 0.05] });
    part(g, geo.cyl(0.072, 0.072, 0.008, 12), p(PIGMENT.ochre), { pos: [0, 0.05, 0.05], ink: false });
  },
  bottle(g, p) {
    // Tokkuri: a round body and a narrow neck.
    part(g, geo.sphere(0.06, 10, 7), p(PIGMENT.washi), { pos: [0, 0.02, 0.04], scale: [1, 1.15, 1] });
    part(g, geo.cyl(0.02, 0.03, 0.08, 8), p(PIGMENT.washi), { pos: [0, 0.11, 0.04] });
    part(g, geo.cyl(0.062, 0.062, 0.02, 10), p(PIGMENT.prussian), { pos: [0, 0.03, 0.04] });
  },
  food(g, p) {
    // Dango: three dumplings on a skewer.
    part(g, geo.cyl(0.005, 0.005, 0.26, 4), p(PIGMENT.woodPale), { pos: [0, 0.08, 0.03], ink: false });
    part(g, geo.sphere(0.03, 8, 6), p(PIGMENT.vermilion), { pos: [0, 0.08, 0.03] });
    part(g, geo.sphere(0.03, 8, 6), p(PIGMENT.washi), { pos: [0, 0.135, 0.03] });
    part(g, geo.sphere(0.03, 8, 6), p(PIGMENT.moss), { pos: [0, 0.19, 0.03] });
  },
  charm(g, p) {
    // A bronze mirror charm with a vermilion cord: its face turns out when the arm is raised.
    part(g, geo.cyl(0.1, 0.1, 0.02, 14), p(PIGMENT.bronze), { pos: [0, -0.06, 0.06] });
    part(g, geo.cyl(0.07, 0.07, 0.022, 14), p(PIGMENT.goldLight), { pos: [0, -0.062, 0.06], ink: false });
    part(g, geo.cone(0.03, 0.12, 5), p(PIGMENT.vermilion), { pos: [0, -0.06, -0.08], rot: [-HALF_PI, 0, 0] });
  },
  scroll(g, p) {
    // A makimono held across the fist.
    part(g, geo.cyl(0.035, 0.035, 0.28, 8), p(PIGMENT.washi), { pos: [0, -0.03, 0.02], rot: [0, 0, HALF_PI] });
    part(g, geo.cyl(0.04, 0.04, 0.03, 8), p(PIGMENT.prussian), { pos: [0.15, -0.03, 0.02], rot: [0, 0, HALF_PI] });
    part(g, geo.cyl(0.04, 0.04, 0.03, 8), p(PIGMENT.prussian), { pos: [-0.15, -0.03, 0.02], rot: [0, 0, HALF_PI] });
  },
  dice(g, p) {
    part(g, geo.box(0.07, 0.07, 0.07), p(PIGMENT.white), { pos: [0.02, -0.05, 0.03], rot: [0.4, 0.6, 0.2] });
    part(g, geo.box(0.06, 0.06, 0.06), p(PIGMENT.white), { pos: [-0.04, -0.06, -0.02], rot: [0.9, 0.2, 0.7] });
    part(g, geo.box(0.02, 0.02, 0.02), p(PIGMENT.vermilion), { pos: [0.02, -0.01, 0.06], rot: [0.4, 0.6, 0.2], ink: false });
  },
};

/** A fresh model of `prop`, grip at the origin, oriented for its mount. */
export function buildProp(prop: PropClass, paint: Paint = sharedToon): Group {
  const outer = new Group();
  outer.name = `prop:${prop}`;
  const inner = new Group();
  if (PROP_INFO[prop].mount === "tip") inner.rotation.x = TIP;
  outer.add(inner);
  BUILD[prop](inner, paint);
  return outer;
}

export const PROP_CLASSES = Object.keys(BUILD) as PropClass[];
