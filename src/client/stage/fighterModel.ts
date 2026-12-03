// The fighter: toon primitives hung on the rig's bone hierarchy (rig.ts), dressed by a Wanderer
// preset (wanderers.ts), holding one prop at a time (propModels.ts). Once the Wanderer's skinned
// Blender model has loaded (fighterGlb.ts) it is worn instead: the graybox hides, the joints move
// onto the model's bones, and each pose turns the bones through the joints. Until then (and in node
// tests, which never load) the graybox is the fighter; nothing above this file changes.
import { Color, Group, Matrix4, Quaternion, Vector3, type MeshToonMaterial, type Object3D } from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GEAR_DEFAULT, NO_DYES, gearIn, type DyeSet, type Gear } from "../../shared/engine/content/cosmetics";
import type { PropClass } from "./contracts";
import { cardWear, type CardWear } from "./cardLook";
import { buildEmoteFan, buildEmoteMane } from "./emoteProps";
import { DECAL_PAINT, dressGlb, driveGlb, glbUrl, groundFix, seatSockets, type GlbFighter } from "./fighterGlb";
import { finishFor, finishPaint } from "./finish";
import { gearNow, headLook, showHead, wearGear, type HeadLook, type WornGear } from "./gear";
import { CAN_LOAD, glbNow, loadGlb } from "./glb";
import { holdTwoHanded } from "./ik";
import { PIGMENT } from "./palette";
import { geo, part } from "./parts";
import { buildCardProp } from "./propMeshes";
import { buildProp, PROP_INFO } from "./propModels";
import { OFF_HAND_GRIP } from "./props";
import { BONE_OFFSET, FAN_INDEX, HIP_HEIGHT, JOINTS, MANE_INDEX, rotIndex, TWO_HAND_INDEX, type JointName, type Pose } from "./rig";
import { FIGHTER_OUTLINE_WIDTH, fighterOutline, fighterToon, setOutline } from "./toon";
import type { WandererLook } from "./wanderers";

export interface FighterModel {
  /** Placed by the stage on its mark, turned to face the opponent. */
  readonly root: Group;
  readonly joints: Readonly<Record<JointName, Group>>;
  readonly look: WandererLook;
  applyPose(pose: Pose): void;
  /**
   * What the fighter holds (null: empty hands): `card`'s Blender model, or the family's graybox
   * while that loads. Models are built once per fighter and kept.
   */
  setProp(prop: PropClass | null, card?: string | null): void;
  readonly prop: PropClass | null;
  /** Hide the held prop while it is in the air (a thrown kunai, rolled dice). */
  setPropVisible(visible: boolean): void;
  /** 0-1 vermilion hit flash, with a thicker outline at full strength. */
  setFlash(amount: number): void;
  /**
   * Leans every body color `amount` (0-1, 0 none) toward `color`: a lasting state's tint (poison
   * green, hex violet). The hit flash washes over it and leaves it in place when it fades.
   */
  setTint(color: number, amount: number): void;
  /** Dyes the Blender model's cloth (the graybox keeps its colors); kept for a model still loading. */
  setDyes(dyes: DyeSet): void;
  /**
   * Puts on the mask and the back item (the Blender model only: the graybox wears none) and the
   * held prop's weapon or shield finish; kept for a model still loading.
   */
  setGear(gear: Gear): void;
  /** Keep upright-mounted props standing; call after the world matrices are updated. */
  settleProps(): void;
  dispose(): void;
}

const HALF_PI = Math.PI / 2;
/**
 * The hit flash: every part but the face washes toward vermilion and glows a little, so the struck
 * fighter turns one hot silhouette. Washi white (the old flash) vanished against the paper-colored
 * sky and walls.
 */
const FLASH = new Color(PIGMENT.vermilion);
const FLASH_TINT = 0.8;
const FLASH_GLOW = 0.45;
/** How much wider the ink line gets at full flash: the blow lands as a heavier stroke. */
const FLASH_LINE = 0.7;
/** The flash strength above which the model wears its hurt face: the first, hardest part of a hit. */
const FLASH_WINCE = 0.25;
/**
 * The Blender heads against the graybox's: measured, their crowns sit about 0.7 m over the head joint
 * (the neck's base) where the graybox's sits 0.29 m over it.
 */
const MANE_GLB_HEAD = 2.4;
/**
 * Worn cards (cardLook.ts CARD_WEAR). The kote is a hand mount, so its file keeps the authoring frame:
 * cuff down -z, knuckles up +z, curled fingers toward -y, thumb at +x. On the socket (forearm +y,
 * fingers -y, a held blade +z) the cuff runs up the forearm, the thumb takes the blade's side and the
 * fingers curl in toward the body (+x on the right hand). The left one is its mirror across the
 * socket's x. `KOTE_SCALE` and `KOTE_AT` grow its armored fist over the fighter's chunky bare one
 * (at 1 the bare knuckles poked out past it) and center it a little past the grip, where that fist is.
 */
const KOTE_TURN = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0)),
);
const KOTE_SCALE = 1.35;
const KOTE_AT: readonly [number, number, number] = [-0.095, 0.035, 0];
/**
 * The cuirass hangs on the chest joint, scaled to the frame (`bulk`): its strap tops at the shoulders,
 * its plate just proud of the chest, its tassets over the hips, and a mirrored back plate behind.
 */
const ARMOR_AT: readonly [number, number, number] = [0, 0.06, 0.0];
/** Wide and deep enough to wrap the chunky glb torso; at the same height the tassets reached the knees. */
const ARMOR_SCALE: readonly [number, number, number] = [1.22, 1.0, 1.45];
/**
 * The side plates: the same shell turned a quarter each way, its width spanning the gap between the
 * front and back plates and its depth just past the torso's flank (deeper ones swallowed the arms).
 * From the side the front and back plates alone stood apart like a sandwich board.
 */
const ARMOR_SIDE_SCALE: readonly [number, number, number] = [1.0, 1.0, 1.25];
/** Parts of the shell only its front wears: the gold chest plate and rim, the shoulder straps, the knot. */
const ARMOR_FRONT_ONLY: ReadonlySet<string> = new Set(["plate", "strap", "knot"]);

/**
 * One part's color: as `made`, leaned toward the status `tint`, then washed toward the flash on top.
 * The face decal (fighterGlb `DECAL_PAINT`) takes the tint but never the flash: washed vermilion and
 * glowing, its dark wince lines sank into the red head for the whole 260 ms the hurt face shows.
 */
export function flashPaint(m: MeshToonMaterial, made: Color, tint: Color, tintNow: number, amount: number): void {
  m.color.copy(made).lerp(tint, tintNow);
  if (m.userData[DECAL_PAINT]) {
    m.emissive.setRGB(0, 0, 0);
    return;
  }
  m.color.lerp(FLASH, amount * FLASH_TINT);
  m.emissive.copy(FLASH).multiplyScalar(amount * FLASH_GLOW);
}

/**
 * The rest of a worn cuirass around its front shell `front`: the back plate (the shell mirrored across
 * the chest) and two side plates without the front's chest plate, straps and knot. One group, sized
 * to the frame by the caller, at the chest joint's center.
 */
export function armorWrap(front: Object3D): Group {
  const wrap = new Group();
  wrap.name = "armor-wrap";
  const back = front.clone(true);
  back.position.set(0, 0, -ARMOR_AT[2]);
  back.rotation.set(0, 0, 0);
  back.scale.set(ARMOR_SCALE[0], ARMOR_SCALE[1], -ARMOR_SCALE[2]);
  wrap.add(back);
  for (const turn of [Math.PI / 2, -Math.PI / 2]) {
    const side = front.clone(true);
    side.position.set(0, 0, 0);
    side.rotation.set(0, turn, 0);
    side.scale.set(ARMOR_SIDE_SCALE[0], ARMOR_SIDE_SCALE[1], ARMOR_SIDE_SCALE[2]);
    side.traverse((o) => {
      if (ARMOR_FRONT_ONLY.has(o.userData.role as string)) o.visible = false;
    });
    wrap.add(side);
  }
  return wrap;
}

export function buildFighter(look: WandererLook): FighterModel {
  const mats = new Map<string, MeshToonMaterial>();
  const paint = (hex: string) => {
    let m = mats.get(hex);
    if (!m) mats.set(hex, (m = fighterToon(hex)));
    return m;
  };
  const outline = fighterOutline();

  const root = new Group();
  root.name = "fighter";
  const body = new Group();
  body.scale.setScalar(look.height);
  root.add(body);

  const joints = Object.fromEntries(JOINTS.map((j) => [j, new Group()])) as Record<JointName, Group>;
  const k = look.bulk;
  // Wider frames carry their shoulders and hips out with them, so limbs never sink into the torso.
  const shoulder = 0.21 + (k - 1) * 0.16;
  const hip = 0.11 + (k - 1) * 0.07;
  for (const j of JOINTS) {
    const [x, y, z] = BONE_OFFSET[j];
    joints[j].name = j;
    const wide = j === "armL" || j === "armR" ? Math.sign(x) * shoulder : j === "legL" || j === "legR" ? Math.sign(x) * hip : x;
    joints[j].position.set(wide, y, z);
  }
  body.add(joints.hips);
  joints.hips.add(joints.spine, joints.legL, joints.legR);
  joints.spine.add(joints.chest);
  joints.chest.add(joints.head, joints.armL, joints.armR);
  joints.armL.add(joints.foreL);
  joints.foreL.add(joints.handL);
  joints.armR.add(joints.foreR);
  joints.foreR.add(joints.handR);
  joints.legL.add(joints.shinL);
  joints.legR.add(joints.shinR);

  const skin = look.skin;
  const sleeve = look.bareArms ? skin : look.top;
  const leg = look.bareLegs ? skin : look.bottom;
  const hakama = look.wideSleeves && !look.bareLegs;

  // ---- torso -------------------------------------------------------------------------------------
  part(joints.hips, geo.box(0.3 * k, 0.18, 0.21 * k), paint(look.bareLegs ? look.belt : look.bottom), { pos: [0, -0.01, 0] });
  part(joints.hips, geo.box(0.33 * k, look.belly > 0 ? 0.13 : 0.08, 0.23 * k), paint(look.belt), { pos: [0, 0.07, 0] });
  part(joints.spine, geo.cyl(0.145 * k, 0.15 * k, 0.26, 10), paint(look.top), { pos: [0, 0.12, 0], scale: [1, 1, 0.78] });
  if (look.belly > 0) part(joints.spine, geo.sphere(look.belly, 12, 9), paint(look.top), { pos: [0, 0.12, 0.04 + look.belly * 0.32], scale: [1, 0.92, 0.85] });
  part(joints.chest, geo.cyl(0.19 * k, 0.15 * k, 0.3, 10), paint(look.top), { pos: [0, 0.13, 0], scale: [1, 1, 0.74] });
  if (!look.bareArms || look.top !== look.skin) {
    // The crossed kimono collar.
    const z = 0.145 * k * 0.74 + 0.01;
    part(joints.chest, geo.box(0.035, 0.22, 0.02), paint(look.accent), { pos: [0.04, 0.17, z], rot: [0.12, 0, -0.38], ink: false });
    part(joints.chest, geo.box(0.035, 0.22, 0.02), paint(look.accent), { pos: [-0.04, 0.17, z], rot: [0.12, 0, 0.38], ink: false });
  }

  // ---- head ----------------------------------------------------------------------------------------
  part(joints.head, geo.cyl(0.05, 0.055, 0.1, 8), paint(skin), { pos: [0, 0.02, 0] });
  part(joints.head, geo.sphere(0.115, 12, 9), paint(skin), { pos: [0, 0.16, 0.005], scale: [1, 1.08, 1] });
  const eye = paint(PIGMENT.sumi);
  part(joints.head, geo.box(0.032, 0.014, 0.01), eye, { pos: [0.042, 0.172, 0.108], ink: false });
  part(joints.head, geo.box(0.032, 0.014, 0.01), eye, { pos: [-0.042, 0.172, 0.108], ink: false });
  dressFace(joints.head, look, paint);
  dressHead(joints.head, look, paint);
  dressExtra(joints, look, paint, k);

  // ---- arms ----------------------------------------------------------------------------------------
  for (const s of ["L", "R"] as const) {
    const arm = joints[`arm${s}`];
    const fore = joints[`fore${s}`];
    const hand = joints[`hand${s}`];
    part(arm, geo.sphere(0.075 * k, 8, 6), paint(look.top), { pos: [0, -0.01, 0] });
    part(arm, geo.capsule(0.056 * k, 0.32, 8), paint(sleeve), { pos: [0, -0.15, 0] });
    part(fore, geo.capsule(0.046 * k, 0.28, 8), paint(sleeve), { pos: [0, -0.13, 0] });
    if (look.wideSleeves) part(fore, geo.cyl(0.075 * k, 0.11 * k, 0.24, 8), paint(look.top), { pos: [0, -0.07, -0.02] });
    part(hand, geo.box(0.075, 0.09, 0.065), paint(skin), { pos: [0, -0.045, 0] });
  }

  // ---- legs ----------------------------------------------------------------------------------------
  for (const s of ["L", "R"] as const) {
    const thigh = joints[`leg${s}`];
    const shin = joints[`shin${s}`];
    if (hakama) {
      part(thigh, geo.cyl(0.1 * k, 0.13 * k, 0.46, 8), paint(look.bottom), { pos: [0, -0.21, 0] });
      part(shin, geo.cyl(0.13 * k, 0.16 * k, 0.34, 8), paint(look.bottom), { pos: [0, -0.15, 0] });
    } else {
      part(thigh, geo.capsule(0.078 * k, 0.48, 8), paint(leg), { pos: [0, -0.22, 0] });
      part(shin, geo.capsule(0.058 * k, 0.42, 8), paint(leg), { pos: [0, -0.2, 0] });
    }
    const foot = look.bareLegs ? (look.face === "tanuki" ? look.bottom : skin) : PIGMENT.washi;
    part(shin, geo.box(0.09 * Math.sqrt(k), 0.07, 0.21), paint(foot), { pos: [0, -0.405, 0.045] });
  }

  // Everything hung on the joints so far is graybox (props come later, on the sockets).
  const jointSet = new Set<Object3D>(Object.values(joints));
  const gray = Object.values(joints).flatMap((j) => j.children.filter((c) => !jointSet.has(c)));

  // ---- props ---------------------------------------------------------------------------------------
  const sockets = { R: new Group(), L: new Group() };
  sockets.R.position.set(0, -0.055, 0.0);
  sockets.L.position.set(0, -0.055, 0.0);
  joints.handR.add(sockets.R);
  joints.handL.add(sockets.L);
  const models = new Map<string, Group>();
  let held: PropClass | null = null;
  let heldKey: string | null = null;
  let heldCard: string | null = null;
  let heldModel: Group | null = null;
  /** A worn pair's second model (the right gauntlet), shown and hidden with the held one. */
  let pairModel: Group | null = null;
  /** The headwear a worn head card puts on (null: the fighter's own from the Style screen). */
  let cardHead: string | null = null;
  /** Whether the held card went on with the Blender model in: a head card is worn only on it. */
  let heldOnGlb = false;
  /** The graybox is up while the card's own model loads; each call checks whether it has. */
  let standIn = false;
  let upright = false;

  const qSocket = new Quaternion();
  const qBody = new Quaternion();
  const grip = new Vector3();
  const arms = {
    L: { upper: joints.armL, lower: joints.foreL, hand: joints.handL },
    R: { upper: joints.armR, lower: joints.foreR, hand: joints.handR },
  };

  // ---- emote props ---------------------------------------------------------------------------------
  // Built with the fighter so the hit flash and the ink line reach them; only the clips that raise
  // their pose channels show them (emoteProps.ts). The fan takes the right hand, so the held prop
  // steps aside while it is out.
  const fan = buildEmoteFan(paint);
  sockets.R.add(fan.root);
  // The Blender heads are far bigger than the graybox's, so each body gets its own mane.
  const manes = { gray: buildEmoteMane(paint), glb: buildEmoteMane(paint, MANE_GLB_HEAD) };
  joints.head.add(manes.gray.root, manes.glb.root);
  let mane = manes.gray;
  /** What the stage asked for (setPropVisible): the fan hides the held prop on top of that. */
  let propWanted = true;
  const showHeld = () => {
    if (heldModel) heldModel.visible = propWanted && !fan.root.visible;
    if (pairModel) pairModel.visible = propWanted && !fan.root.visible;
  };

  /** Hold a two-handed weapon in both hands (ik.ts), as far as the pose's weight asks. */
  const twoHand = (weight: number) => {
    const at = held && OFF_HAND_GRIP[held];
    if (!at || weight <= 0) return;
    const hold = PROP_INFO[held!].hand;
    const free = hold === "R" ? "L" : "R";
    holdTwoHanded(arms[hold], sockets[hold], arms[free], sockets[free], grip.set(at[0], at[1], at[2]), weight);
  };

  setOutline(root, outline);
  const base = new Map([...mats.values()].map((m) => [m, m.color.clone()]));

  // ---- the Blender model ---------------------------------------------------------------------------
  const hipsRest = new Vector3(0, HIP_HEIGHT, 0);
  let glb: GlbFighter | null = null;
  /** The file failed to load, or its skeleton is not the rig's: keep the graybox for good. */
  let glbRefused = false;
  let glbAsked = false;
  let gltf: GLTF | null = null;
  let flashNow = 0;
  const tint = new Color();
  let tintNow = 0;
  let dyes: DyeSet = NO_DYES;
  let gear: Gear = {};
  /** The gear parts and own head parts asked for, and the look on the model now (as its key). */
  let head: HeadLook = headLook(undefined);
  let wornKey = "";
  let worn: WornGear[] = [];
  const headNow = () => headLook(cardHead ? { ...gear, headwear: cardHead } : gear);

  /** Swap the graybox for the model once its file is in (checked on every pose until it is). */
  const wear = () => {
    if (glb || glbRefused) return;
    const url = glbUrl(look.glb);
    if (!glbAsked && CAN_LOAD) {
      // One ask per fighter: glb.ts forgets a failed load so a later caller may retry, and asking
      // again every frame would refetch a missing file sixty times a second. A file already in (the
      // Home fighter waits for it) is worn on this very frame.
      glbAsked = true;
      gltf = glbNow(url);
      if (!gltf) {
        loadGlb(url).then(
          (g) => (gltf = g),
          (e) => {
            glbRefused = true;
            console.warn("[stage] fighter model failed to load; keeping the graybox", url, e);
          },
        );
      }
    }
    if (!gltf) return;
    glb = dressGlb(gltf.scene);
    if (!glb) {
      glbRefused = true;
      console.warn("[stage] fighter model has an unexpected skeleton", look.glb);
      return;
    }
    body.add(glb.root);
    for (const m of gray) m.visible = false;
    for (const j of JOINTS) if (j !== "hips") joints[j].position.copy(glb.rig.offset[j]);
    hipsRest.copy(glb.rig.offset.hips);
    seatSockets(sockets, glb.rig);
    mane.set(0);
    mane = manes.glb;
    for (const m of glb.paints) base.set(m, m.color.clone());
    glb.setDyes(dyes);
    flash(flashNow);
  };

  /** Hang the wanted parts once the model and the gear file are both in (checked on every pose). */
  const dressGear = () => {
    const key = `${head.parts.join("|")}/${+head.hat}${+head.crest}${+head.snout}`;
    if (!glb || key === wornKey) return;
    const kit = head.parts.length ? gearNow() : null;
    if (head.parts.length && !kit) return;
    for (const w of worn) {
      for (const p of w.paints) base.delete(p);
      w.dispose();
    }
    worn = [];
    for (const id of head.parts) {
      const w = wearGear(kit!, id, look.glb, glb);
      if (!w) continue;
      worn.push(w);
      for (const p of w.paints) base.set(p, p.color.clone());
    }
    showHead(glb.root, head);
    wornKey = key;
    flash(flashNow);
  };

  const flash = (amount: number) => {
    flashNow = amount;
    for (const [m, c] of base) flashPaint(m, c, tint, tintNow, amount);
    const width = FIGHTER_OUTLINE_WIDTH * (1 + amount * FLASH_LINE);
    outline.uniforms.uWidth.value = width;
    if (glb) {
      glb.outline.uniforms.uWidth.value = width;
      // The struck face winces while the flash is up.
      glb.setFace(amount > FLASH_WINCE ? "hurt" : "neutral");
    }
  };

  const setProp = (prop: PropClass | null, card: string | null = null) => {
    // A finish paints a model once, as it is built, so each finish is its own kept model. Held dice
    // take the dice skin instead (its graybox stays as made).
    const skin = gearIn(gear, "diceSkin");
    const finish = prop !== "dice" ? finishFor(gear, prop, card) : skin === GEAR_DEFAULT.diceSkin ? null : skin;
    const key = prop && `${prop}|${card ?? ""}|${finish ?? ""}`;
    heldCard = card;
    if (key === heldKey && !standIn && heldOnGlb === !!glb) return;
    let m = key ? models.get(key) : undefined;
    if (!m && prop && card) {
      const built = buildCardProp(card, finish);
      if (built) models.set(key!, (m = built));
    }
    if (key === heldKey && !m) return;
    if (heldModel) heldModel.removeFromParent();
    if (pairModel) pairModel.removeFromParent();
    held = prop;
    heldKey = key;
    heldModel = null;
    pairModel = null;
    standIn = false;
    upright = false;
    heldOnGlb = !!glb;
    // Armor is worn, not carried (cardLook.ts). A head card is a headwear piece, so it goes on only
    // once the Blender model (and its gear) is in; the graybox holds it until then.
    const wear: CardWear | null = m ? cardWear(card) : null;
    const onHead = wear?.slot === "head" && glb ? wear.headwear : null;
    if (onHead !== cardHead) {
      cardHead = onHead;
      head = headNow();
      dressGear();
    }
    if (!prop || onHead) return;
    if (!m) {
      // The card's model is still loading (or it has none): its family's graybox stands in.
      standIn = !!card;
      const gray = `${prop}||${finish ?? ""}`;
      m = models.get(gray);
      if (!m) {
        models.set(gray, (m = buildProp(prop, finish ? finishPaint(finish, prop) : undefined)));
        setOutline(m, outline);
      }
    } else if (!m.userData.inked) {
      setOutline(m, outline);
      m.userData.inked = true;
    }
    heldModel = m;
    if (wear?.slot === "forearms") {
      // One gauntlet on each fist: the card's model on the right, its mirror on the left.
      sockets.R.add(m);
      m.quaternion.copy(KOTE_TURN);
      m.position.set(KOTE_AT[0], KOTE_AT[1], KOTE_AT[2]);
      m.scale.setScalar(KOTE_SCALE);
      const pairKey = `${key}|pair`;
      let p = models.get(pairKey);
      if (!p) {
        models.set(pairKey, (p = m.clone(true)));
        // Model y lands on the socket's x, so flipping it mirrors the fist across the body.
        p.scale.y = -KOTE_SCALE;
        p.position.x = -KOTE_AT[0];
      }
      sockets.L.add(p);
      pairModel = p;
    } else if (wear?.slot === "torso") {
      joints.chest.add(m);
      m.quaternion.identity();
      m.position.set(ARMOR_AT[0], ARMOR_AT[1], ARMOR_AT[2] * k);
      m.scale.set(ARMOR_SCALE[0] * k, ARMOR_SCALE[1] * k, ARMOR_SCALE[2] * k);
      // The model is the front shell only. A real dou wraps the body, so the rest of it is the same
      // shell again: mirrored across the chest for the back plate, turned a quarter for each side.
      const pairKey = `${key}|wrap`;
      let p = models.get(pairKey);
      if (!p) models.set(pairKey, (p = armorWrap(m)));
      joints.chest.add(p);
      p.position.set(ARMOR_AT[0], ARMOR_AT[1], 0);
      p.scale.setScalar(k);
      pairModel = p;
    } else {
      const info = PROP_INFO[prop];
      sockets[info.hand].add(m);
      m.quaternion.identity();
      upright = info.mount === "upright";
    }
    showHeld();
  };

  return {
    root,
    joints,
    look,
    get prop() {
      return held;
    },
    applyPose(pose) {
      wear();
      dressGear();
      const lift = glb ? groundFix(pose, glb.rig.legs) : 0;
      joints.hips.position.set(hipsRest.x + pose[0], hipsRest.y + pose[1] + lift, hipsRest.z + pose[2]);
      for (const j of JOINTS) {
        const i = rotIndex(j);
        joints[j].rotation.set(pose[i], pose[i + 1], pose[i + 2]);
      }
      twoHand(pose[TWO_HAND_INDEX]);
      fan.set(pose[FAN_INDEX]);
      mane.set(pose[MANE_INDEX]);
      showHeld();
      if (glb) driveGlb(glb.rig, joints);
    },
    setProp,
    setPropVisible(visible) {
      propWanted = visible;
      showHeld();
    },
    setFlash(amount) {
      flash(amount);
    },
    setTint(color, amount) {
      tint.setHex(color);
      tintNow = Math.min(1, Math.max(0, amount));
      flash(flashNow);
    },
    setDyes(next) {
      dyes = next;
      glb?.setDyes(next);
    },
    setGear(next) {
      gear = next;
      head = headNow();
      // Models in a finish no longer worn are dropped (their geometry and coats are shared, so
      // there is nothing to free), and the held prop is rebuilt in the new one.
      const keep = [gearIn(next, "weaponFinish"), gearIn(next, "shieldFinish")];
      for (const k of models.keys()) {
        const f = k.split("|")[2];
        if (f && !keep.includes(f)) models.delete(k);
      }
      if (held) setProp(held, heldCard);
      dressGear();
    },
    settleProps() {
      if (!heldModel || !upright) return;
      // local = inverse(socket world) * body world: the prop stands in the fighter's own frame.
      heldModel.parent!.getWorldQuaternion(qSocket);
      body.getWorldQuaternion(qBody);
      heldModel.quaternion.copy(qSocket.invert().multiply(qBody));
    },
    dispose() {
      root.removeFromParent();
      for (const m of mats.values()) m.dispose();
      mats.clear();
      outline.dispose();
      for (const w of worn) w.dispose();
      glb?.dispose();
    },
  };
}

type Paint = (hex: string) => MeshToonMaterial;

function dressFace(head: Group, look: WandererLook, paint: Paint) {
  switch (look.face) {
    case "cloth":
      part(head, geo.box(0.2, 0.085, 0.07), paint(look.top), { pos: [0, 0.115, 0.075] });
      break;
    case "kumadori": {
      // Red sweeps up from the eyes and a red mouth line: the aragoto hero's make-up.
      const red = paint(PIGMENT.vermilion);
      part(head, geo.box(0.07, 0.016, 0.01), red, { pos: [0.06, 0.2, 0.1], rot: [0, 0.35, 0.55], ink: false });
      part(head, geo.box(0.07, 0.016, 0.01), red, { pos: [-0.06, 0.2, 0.1], rot: [0, -0.35, -0.55], ink: false });
      part(head, geo.box(0.05, 0.012, 0.01), red, { pos: [0, 0.105, 0.11], ink: false });
      break;
    }
    case "tanuki": {
      const dark = paint(look.hair);
      part(head, geo.box(0.07, 0.045, 0.02), dark, { pos: [0.042, 0.17, 0.1], ink: false });
      part(head, geo.box(0.07, 0.045, 0.02), dark, { pos: [-0.042, 0.17, 0.1], ink: false });
      part(head, geo.sphere(0.055, 8, 6), paint(PIGMENT.washiShade), { pos: [0, 0.115, 0.085], scale: [1, 0.75, 0.9] });
      part(head, geo.sphere(0.02, 6, 5), paint(PIGMENT.sumi), { pos: [0, 0.13, 0.14], ink: false });
      break;
    }
    default:
      break;
  }
}

function dressHead(head: Group, look: WandererLook, paint: Paint) {
  const hair = paint(look.hair);
  const cap = () => part(head, geo.dome(0.122, 10, 4), hair, { pos: [0, 0.17, -0.005], scale: [1, 1.05, 1.02] });
  switch (look.headgear) {
    case "kasa":
      // The ronin's wide straw hat: a shallow cone that hides the eyes from above.
      cap();
      part(head, geo.cone(0.36, 0.17, 14), paint(look.accent), { pos: [0, 0.33, 0] });
      break;
    case "hood":
      part(head, geo.sphere(0.135, 10, 8), paint(look.top), { pos: [0, 0.175, -0.02], scale: [1, 1.08, 1.05] });
      break;
    case "topknot":
      cap();
      part(head, geo.box(0.03, 0.03, 0.11), hair, { pos: [0, 0.3, 0.02] });
      break;
    case "ponytail":
      cap();
      part(head, geo.capsule(0.035, 0.4, 6), hair, { pos: [0, 0.03, -0.14], rot: [0.18, 0, 0] });
      part(head, geo.box(0.07, 0.05, 0.02), paint(look.accent), { pos: [0, 0.2, -0.13], ink: false });
      break;
    case "mane": {
      // The kabuki lion's mane: a great white sweep from the crown down past the shoulders.
      cap();
      const white = paint(look.hair);
      part(head, geo.cone(0.21, 0.95, 10), white, { pos: [0, -0.12, -0.13], rot: [0.12, 0, 0] });
      part(head, geo.sphere(0.14, 10, 7), white, { pos: [0, 0.23, -0.04], scale: [1.1, 0.9, 1.1] });
      break;
    }
    case "headband":
      cap();
      part(head, geo.torus(0.122, 0.016, 4, 14), paint(look.accent), { pos: [0, 0.2, 0], rot: [HALF_PI, 0, 0] });
      part(head, geo.box(0.02, 0.1, 0.012), paint(look.accent), { pos: [0.03, 0.15, -0.125], rot: [0.2, 0, 0.3], ink: false });
      break;
    case "ears-leaf": {
      const fur = paint(look.hair);
      part(head, geo.cone(0.045, 0.08, 6), fur, { pos: [0.08, 0.27, -0.01], rot: [0, 0, -0.35] });
      part(head, geo.cone(0.045, 0.08, 6), fur, { pos: [-0.08, 0.27, -0.01], rot: [0, 0, 0.35] });
      part(head, geo.sphere(0.06, 8, 5), paint(look.accent), { pos: [0, 0.29, 0.03], rot: [0.3, 0.5, 0], scale: [0.7, 0.18, 1.5] });
      break;
    }
    case "cowl":
      part(head, geo.sphere(0.148, 10, 8), paint(look.accent), { pos: [0, 0.17, -0.03], scale: [1, 1.1, 1.05] });
      part(head, geo.cyl(0.12, 0.15, 0.1, 10), paint(look.accent), { pos: [0, 0.02, -0.01] });
      break;
  }
}

function dressExtra(j: Record<JointName, Group>, look: WandererLook, paint: Paint, k: number) {
  const accent = paint(look.accent);
  switch (look.extra) {
    case "scarf":
      part(j.chest, geo.torus(0.1, 0.035, 5, 12), accent, { pos: [0, 0.3, 0], rot: [HALF_PI, 0, 0] });
      part(j.chest, geo.box(0.07, 0.42, 0.02), accent, { pos: [0.06, 0.12, -0.17 * k], rot: [-0.3, 0, -0.08] });
      break;
    case "beads":
      part(j.chest, geo.torus(0.25 * k, 0.026, 5, 18), paint(PIGMENT.bronze), { pos: [0, 0.14, 0.01], rot: [HALF_PI, 0, 0.75], scale: [1, 0.8, 1] });
      break;
    case "rope": {
      // The yokozuna's white rope with its paper streamers.
      part(j.hips, geo.torus(0.2 * k, 0.045, 5, 16), paint(PIGMENT.washi), { pos: [0, 0.11, 0], rot: [HALF_PI, 0, 0], scale: [1, 0.78, 1] });
      for (const x of [-0.1, 0, 0.1]) part(j.hips, geo.box(0.04, 0.13, 0.01), paint(PIGMENT.white), { pos: [x * k, 0.0, 0.17 * k], ink: false });
      break;
    }
    case "sash":
      // A sheathed sword through the obi, hilt forward and up.
      part(j.hips, geo.box(0.035, 0.035, 0.78), paint(PIGMENT.sumi), { pos: [0.19 * k, 0.06, -0.08], rot: [-0.3, 0.12, 0] });
      part(j.hips, geo.box(0.03, 0.03, 0.22), paint(look.belt), { pos: [0.17 * k, 0.21, 0.4], rot: [-0.3, 0.12, 0] });
      break;
    case "basket":
      part(j.hips, geo.cyl(0.1, 0.085, 0.13, 10), paint(PIGMENT.woodPale), { pos: [-0.24 * k, -0.04, 0.02] });
      break;
    case "tail":
      part(j.hips, geo.capsule(0.095, 0.48, 8), paint(look.skin), { pos: [0, -0.15, -0.28], rot: [0.95, 0, 0] });
      part(j.hips, geo.sphere(0.08, 8, 6), paint(look.hair), { pos: [0, -0.3, -0.45] });
      break;
    case "none":
      break;
  }
}
