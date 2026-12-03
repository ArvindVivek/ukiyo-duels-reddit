// Each Wanderer's graybox silhouette (PLAN Part 5: a named preset of parts). Pure data: the
// fighter model reads it. Phase 5 swaps the primitives for Blender parts on the same skeleton;
// these presets only have to make the eight read apart at a glance, by shape first, color second.
import type { WandererId } from "./contracts";
import { PIGMENT } from "./palette";

export type Headgear = "kasa" | "hood" | "topknot" | "ponytail" | "mane" | "headband" | "ears-leaf" | "cowl";
export type FaceMark = "plain" | "cloth" | "kumadori" | "tanuki";
export type Extra = "scarf" | "beads" | "rope" | "sash" | "basket" | "tail" | "none";

export interface WandererLook {
  /** The skinned Blender model: public/assets/fighters/<glb>.glb (fighterGlb.ts). */
  glb: string;
  /** Uniform scale of the whole figure. */
  height: number;
  /** Torso and limb girth (1 = average). */
  bulk: number;
  /** Belly sphere radius in meters, 0 for none. */
  belly: number;
  skin: string;
  /** Jacket and sleeves. */
  top: string;
  /** Hakama, trousers or legs. */
  bottom: string;
  /** The obi, belt or mawashi. */
  belt: string;
  /** Headgear, scarf, trim. */
  accent: string;
  hair: string;
  headgear: Headgear;
  face: FaceMark;
  extra: Extra;
  /** Wide kimono sleeves hanging from the arms. */
  wideSleeves: boolean;
  /** Bare forearms (skin) instead of sleeves to the wrist. */
  bareArms: boolean;
  /** Bare legs (skin) below the belt. */
  bareLegs: boolean;
}

export const WANDERERS: Readonly<Record<WandererId, WandererLook>> = {
  ronin: {
    glb: "ronin",
    height: 1,
    bulk: 1,
    belly: 0,
    skin: PIGMENT.skinWarm,
    top: PIGMENT.indigo,
    bottom: PIGMENT.sumiSoft,
    belt: PIGMENT.ochre,
    accent: PIGMENT.washiShade,
    hair: PIGMENT.sumi,
    headgear: "kasa",
    face: "plain",
    extra: "sash",
    wideSleeves: true,
    bareArms: false,
    bareLegs: false,
  },
  kunoichi: {
    glb: "kunoichi",
    height: 0.94,
    bulk: 0.86,
    belly: 0,
    skin: PIGMENT.skinLight,
    top: PIGMENT.plum,
    bottom: PIGMENT.sumi,
    belt: PIGMENT.vermilion,
    accent: PIGMENT.vermilion,
    hair: PIGMENT.sumi,
    headgear: "hood",
    face: "cloth",
    extra: "scarf",
    wideSleeves: false,
    bareArms: false,
    bareLegs: false,
  },
  "shrine-keeper": {
    glb: "shrine-keeper",
    height: 0.96,
    bulk: 0.9,
    belly: 0,
    skin: PIGMENT.skinLight,
    top: PIGMENT.white,
    bottom: PIGMENT.vermilion,
    belt: PIGMENT.vermilionDeep,
    accent: PIGMENT.gold,
    hair: PIGMENT.sumi,
    headgear: "ponytail",
    face: "plain",
    extra: "none",
    wideSleeves: true,
    bareArms: false,
    bareLegs: false,
  },
  sumo: {
    glb: "sumo",
    height: 1.08,
    bulk: 1.45,
    belly: 0.3,
    skin: PIGMENT.skinWarm,
    top: PIGMENT.skinWarm,
    bottom: PIGMENT.skinWarm,
    belt: PIGMENT.prussian,
    accent: PIGMENT.washi,
    hair: PIGMENT.sumi,
    headgear: "topknot",
    face: "plain",
    extra: "rope",
    wideSleeves: false,
    bareArms: true,
    bareLegs: true,
  },
  "warrior-monk": {
    glb: "warrior-monk",
    height: 1.04,
    bulk: 1.12,
    belly: 0,
    skin: PIGMENT.skinDeep,
    top: PIGMENT.sumiSoft,
    bottom: PIGMENT.sumi,
    belt: PIGMENT.ochre,
    accent: PIGMENT.washi,
    hair: PIGMENT.sumi,
    headgear: "cowl",
    face: "plain",
    extra: "beads",
    wideSleeves: true,
    bareArms: false,
    bareLegs: false,
  },
  "kabuki-star": {
    glb: "kabuki-star",
    height: 1,
    bulk: 1,
    belly: 0,
    skin: PIGMENT.white,
    top: PIGMENT.vermilion,
    bottom: PIGMENT.gold,
    belt: PIGMENT.sumi,
    accent: PIGMENT.washi,
    hair: PIGMENT.washi,
    headgear: "mane",
    face: "kumadori",
    extra: "none",
    wideSleeves: true,
    bareArms: false,
    bareLegs: false,
  },
  "pearl-diver": {
    glb: "pearl-diver",
    height: 0.95,
    bulk: 0.88,
    belly: 0,
    skin: PIGMENT.skinDeep,
    top: PIGMENT.white,
    bottom: PIGMENT.prussianLight,
    belt: PIGMENT.prussian,
    accent: PIGMENT.white,
    hair: PIGMENT.sumi,
    headgear: "headband",
    face: "plain",
    extra: "basket",
    wideSleeves: false,
    bareArms: true,
    bareLegs: true,
  },
  tanuki: {
    glb: "tanuki",
    height: 0.9,
    bulk: 1.2,
    belly: 0.26,
    skin: PIGMENT.fur,
    top: PIGMENT.fur,
    bottom: PIGMENT.furDark,
    belt: PIGMENT.ochre,
    accent: PIGMENT.moss,
    hair: PIGMENT.furDark,
    headgear: "ears-leaf",
    face: "tanuki",
    extra: "tail",
    wideSleeves: false,
    bareArms: true,
    bareLegs: true,
  },
};

export const WANDERER_IDS = Object.keys(WANDERERS) as WandererId[];
