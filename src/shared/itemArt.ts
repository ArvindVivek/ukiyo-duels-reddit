// Copied from ../ukiyo lib/game/itemArt.ts at ukiyo@1db0272 (never edited there). Duels' cards share
// Ukiyo's item ids, so every card wears the same picture as in Ukiyo. Local changes: none.
/**
 * Item art (v16) — hand-authored clip-art, one picture per item and action.
 *
 * Pure strings: no React, no Phaser, no assets, no text glyphs. Every picture
 * is a `viewBox="0 0 96 96"` SVG on a transparent ground (the card supplies the
 * frame), drawn in ONE style so forty of them read as a set:
 *   - a bold dark outline (INK) around every silhouette
 *   - flat saturated fills, with ONE highlight and ONE shadow clipped inside
 *   - one big shape, centered, recognizable at 48px
 *
 * Long things (blades, poles) are authored standing upright on the x=48 axis
 * and then tilted as a group, which keeps the path numbers easy to read.
 * Contract: docs/REVAMP_V16.md, docs/REVAMP_V17.md.
 *
 * ACTIONS are the cards every fighter holds without buying anything: Attack 1
 * (`strike`), Defend 1 (`guard`), Heal 1 (`mend`) and the default ability
 * (`gamble`). The old "Chance it" picture is GONE with the move itself — the
 * engine dropped "chance" from `ActionKind` in v17, and a picture nothing can
 * play is a card face waiting to promise a rule the fight no longer has.
 */

export type ActionArtId = "strike" | "guard" | "mend" | "gamble";

export const KIND_HEX = {
  attack: { base: "#ef4f4f", deep: "#9c2424" },
  defend: { base: "#3f8cff", deep: "#1f4fa8" },
  heal: { base: "#35c46f", deep: "#1b7a41" },
  ability: { base: "#b36bff", deep: "#6a2fb3" },
} as const;

/* ------------------------------------------------------------------ palette */

const INK = "#1a120d";
const SW = 3.5;

const WOOD = "#b9733a";
const WOOD_DARK = "#7a4520";
const WOOD_LIGHT = "#d9a066";
const STEEL = "#d5dde8";
const STEEL_MID = "#aeb8c6";
const IRON = "#6f7a8a";
const GOLD = "#f7b93e";
const GOLD_DEEP = "#d18f1a";
const RED = "#e5484d";
const RED_DEEP = "#a8272c";
const CREAM = "#fff1d6";
const WHITE = "#fffaf0";
const STRAW = "#e8c45a";
const LEAF = "#35c46f";
const LEAF_LIGHT = "#6fe08f";
const LEAF_DARK = "#1b7a41";
const SKIN = "#f2b57a";
const BLUE = "#3f8cff";
const PURPLE = "#b36bff";

/* ------------------------------------------------------------ path builders */

const n = (v: number) => Math.round(v * 100) / 100;

/** Circle as a path, so every silhouette goes through the same `shape()`. */
const C = (cx: number, cy: number, r: number) =>
  `M${n(cx - r)} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const E = (cx: number, cy: number, rx: number, ry: number) =>
  `M${n(cx - rx)} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
/** Rounded rectangle. */
const R = (x: number, y: number, w: number, h: number, r = 0) =>
  r <= 0
    ? `M${x} ${y}h${w}v${h}h${-w}Z`
    : `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
/** Four-point sparkle. */
const STAR4 = (cx: number, cy: number, r: number) => {
  const k = r * 0.28;
  return `M${cx} ${cy - r}L${cx + k} ${cy - k}L${cx + r} ${cy}L${cx + k} ${cy + k}L${cx} ${cy + r}L${cx - k} ${cy + k}L${cx - r} ${cy}L${cx - k} ${cy - k}Z`;
};
/** Spiky burst with `points` tips between two radii. */
const BURST = (cx: number, cy: number, r1: number, r0: number, points: number, turn = 0) => {
  let d = "";
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points + turn;
    const r = i % 2 === 0 ? r1 : r0;
    d += `${i === 0 ? "M" : "L"}${n(cx + Math.sin(a) * r)} ${n(cy - Math.cos(a) * r)}`;
  }
  return `${d}Z`;
};

/* ------------------------------------------------------------- draw helpers */

// Clip ids must be unique inside one picture; `build()` resets the pair below.
let clipPrefix = "a";
let clipCount = 0;

const STROKE = `stroke="${INK}" stroke-linejoin="round" stroke-linecap="round"`;

/**
 * One outlined silhouette. `inside` is painted over the fill and clipped to
 * the silhouette, then the outline goes on top so it is never tinted.
 */
function shape(d: string, fill: string, inside = "", sw = SW): string {
  if (!inside) return `<path d="${d}" fill="${fill}" ${STROKE} stroke-width="${sw}"/>`;
  const id = `${clipPrefix}${clipCount++}`;
  return (
    `<clipPath id="${id}"><path d="${d}"/></clipPath>` +
    `<path d="${d}" fill="${fill}"/>` +
    `<g clip-path="url(#${id})">${inside}</g>` +
    `<path d="${d}" fill="none" ${STROKE} stroke-width="${sw}"/>`
  );
}
/** A flat patch of color with no outline. */
const flat = (d: string, fill: string, opacity = 1) =>
  `<path d="${d}" fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ""}/>`;
/** THE highlight and THE shadow. Use inside `shape()` so they are clipped. */
const shine = (d: string, opacity = 0.5) => flat(d, "#ffffff", opacity);
const shade = (d: string, opacity = 0.2) => flat(d, "#000000", opacity);
/** Shadow for anything standing on the x=48 axis: the right-hand half. */
const shadeRight = (x = 48, opacity = 0.2) => shade(R(x, -40, 120, 200), opacity);
/** Shadow for round things: everything outside a circle nudged up and left. */
const shadeRound = (cx: number, cy: number, r: number, opacity = 0.2) =>
  `<path d="M-40 -40h200v200h-200Z${C(cx - r * 0.16, cy - r * 0.16, r * 0.92)}" fill="#000000" fill-opacity="${opacity}" fill-rule="evenodd"/>`;
/** An outlined line (rope, string, shaft, wisp of steam). */
const cord = (d: string, color: string, w: number) =>
  `<path d="${d}" fill="none" ${STROKE} stroke-width="${w + 4}"/>` +
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
/** A thin drawn detail: a crease, a seam, wood grain. */
const mark = (d: string, w = 2.2, color = INK) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const dot = (cx: number, cy: number, r: number, fill: string) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
/** Overlapping circles outlined as ONE blob (smoke, cloud). */
const blob = (circles: ReadonlyArray<readonly [number, number, number]>, fill: string) =>
  circles.map(([x, y, r]) => `<path d="${C(x, y, r)}" fill="${fill}" ${STROKE} stroke-width="${SW * 2}"/>`).join("") +
  circles.map(([x, y, r]) => flat(C(x, y, r), fill)).join("");
const tilt = (deg: number, inner: string, cx = 48, cy = 48) =>
  `<g transform="rotate(${deg} ${cx} ${cy})">${inner}</g>`;
const move = (dx: number, dy: number, inner: string) =>
  `<g transform="translate(${dx} ${dy})">${inner}</g>`;
/** Scale about the center of the picture. */
const fit = (s: number, inner: string, dx = 0, dy = 0) =>
  `<g transform="translate(${48 + dx} ${48 + dy}) scale(${s}) translate(-48 -48)">${inner}</g>`;
const sparkle = (cx: number, cy: number, r: number, fill = "#ffe680") => shape(STAR4(cx, cy, r), fill, "", 2.5);

function build(prefix: string, draw: () => string): string {
  clipPrefix = `${prefix}-`;
  clipCount = 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${draw()}</svg>`;
}

/* ---------------------------------------------------------------- shared bits */

/** A wrapped grip: colored sleeve with two dark bands. */
const grip = (x: number, y: number, w: number, h: number, color: string) =>
  shape(R(x, y, w, h, 3), color, shadeRight()) +
  mark(`M${x + 1} ${y + h * 0.35}h${w - 2}`) +
  mark(`M${x + 1} ${y + h * 0.68}h${w - 2}`);

/* ------------------------------------------------------------------- attack */

const club = () =>
  tilt(
    40,
    shape(
      "M43 95L41 52Q32 24 37 12Q48 -2 59 12Q64 24 55 52L53 95Q48 99 43 95Z",
      WOOD,
      shadeRight(50) + shine(R(39.5, 10, 4.5, 30, 2))
    ) +
      mark("M45 16V30M51 24V42", 2, WOOD_DARK) +
      grip(40.5, 70, 15, 20, WOOD_DARK)
  );

const dagger = () =>
  tilt(
    40,
    fit(
      0.94,
      shape("M48 2Q63 30 57 60L39 60Q33 30 48 2Z", STEEL_MID, shadeRight() + shine("M45 10Q39 32 42 56L45 56Z")) +
        mark("M48 10V58", 2) +
        shape(R(30, 58, 36, 8, 4), IRON, shadeRight()) +
        grip(42, 66, 12, 20, WOOD_DARK) +
        shape(C(48, 91, 6.5), IRON, shadeRound(48, 91, 6.5))
    )
  );

const sword = () =>
  tilt(
    40,
    shape("M48 -6L57 8L56 62L40 62L39 8Z", STEEL, shadeRight() + flat(R(46.4, 10, 3.2, 48, 1.6), "#8e9bab")) +
      shape("M24 59Q48 55 72 59L72 68Q48 64 24 68Z", GOLD, shadeRight()) +
      grip(43, 67, 10, 19, "#3f6fd8") +
      shape(C(48, 92, 7), GOLD, shadeRound(48, 92, 7))
  );

const katana = () =>
  move(
    8,
    6,
    tilt(
      -38,
      shape(
        "M40 62C40 40 37 20 26 -6C48 12 57 38 57 62Z",
        "#eef3f9",
        flat("M40 62C40 40 37 20 26 -6C38 16 47 40 47 62Z", "#9aa7b8")
      ) +
        shape(R(39.5, 56, 18, 6, 1), GOLD) +
        shape(E(48.5, 65, 16, 5.5), GOLD_DEEP, shine(E(44, 63.5, 6, 1.5), 0.45)) +
        shape(
          R(42, 68, 13, 26, 3),
          RED,
          flat("M48.5 70l4 4l-4 4l-4 -4ZM48.5 78l4 4l-4 4l-4 -4ZM48.5 86l4 4l-4 4l-4 -4Z", CREAM)
        ) +
        shape(R(41, 92, 15, 6, 2), "#2b2b33")
    )
  );

const axe = () =>
  move(
    -6,
    0,
    tilt(
      26,
      shape(R(44, 8, 9, 88, 3), WOOD, shadeRight(49)) +
        shape("M40 26L22 35L40 44Z", STEEL_MID) +
        shape(
          "M40 16L56 14Q72 2 86 10Q96 36 86 62Q72 68 56 54L40 52Z",
          STEEL_MID,
          shine("M78 4Q90 36 78 66L100 70L100 0Z", 0.7) + shade("M40 40L100 40L100 80L40 80Z", 0.16)
        ) +
        shape(R(41, 12, 15, 6, 2), GOLD) +
        shape(R(41, 50, 15, 6, 2), GOLD) +
        grip(43, 72, 11, 18, WOOD_DARK)
    )
  );

const spear = () =>
  tilt(
    45,
    shape(R(44, 30, 8, 72, 3), "#8a5426", shadeRight(48.5)) +
      shape("M41 36Q30 46 36 60L47 42Z", RED) +
      shape("M55 36Q66 46 60 60L49 42Z", RED_DEEP) +
      shape("M48 -10Q62 12 55 32L41 32Q34 12 48 -10Z", STEEL, shadeRight()) +
      mark("M48 -2V30", 2) +
      shape(R(41, 30, 14, 7, 2), GOLD)
  );

const hammer = () =>
  tilt(
    30,
    fit(
      0.84,
      shape(R(43.5, 30, 9, 68, 3), WOOD, shadeRight(49)) +
        grip(42.5, 76, 11, 16, WOOD_DARK) +
        shape(
          R(14, 2, 68, 36, 7),
          STEEL_MID,
          flat(R(24, 0, 8, 40), GOLD) + flat(R(64, 0, 8, 40), GOLD) + shade(R(0, 22, 96, 20), 0.22) + shine(R(18, 6, 60, 5, 2.5))
        ) +
        mark("M24 2V38") +
        mark("M32 2V38") +
        mark("M64 2V38") +
        mark("M72 2V38"),
      0,
      9
    )
  );

const sickle = () =>
  move(
    5,
    2,
    tilt(
      14,
      shape(R(54, 30, 9, 56, 3), WOOD_DARK, shadeRight(59)) +
        mark("M55 58h7") +
        mark("M55 68h7") +
        mark("M55 78h7") +
        shape(
          "M64 36Q62 4 32 6Q8 10 2 40Q18 22 36 24Q52 26 52 40Z",
          "#eef3f9",
          flat("M-10 -10H30V70H-10Z", RED) + flat("M30 -10H40V70H30Z", RED, 0.45) + shine("M60 20Q52 8 36 9L36 13Q50 12 56 22Z", 0.8)
        ) +
        shape(R(51, 32, 15, 8, 2), GOLD) +
        shape("M6 50q-6 9 0 14q6 -5 0 -14Z", RED, shine(E(4, 58, 1.2, 2.5), 0.7))
    )
  );

const naginata = () =>
  tilt(
    -45,
    fit(
      0.88,
      shape(R(44, 34, 8, 62, 3), "#9b2f35", shadeRight(48.5)) +
      shape(R(44, 50, 8.5, 5, 1), GOLD, "", 2.5) +
      shape(R(44, 64, 8.5, 5, 1), GOLD, "", 2.5) +
      shape(R(43.5, 92, 9.5, 8, 2.5), GOLD) +
      shape(
        "M40 36C36 18 40 2 58 -12C64 6 62 22 56 36Z",
        "#eef3f9",
        flat("M40 36C36 18 40 2 58 -12C50 6 47 20 47 36Z", "#9aa7b8")
      ) +
      shape(E(48, 37, 11, 4), GOLD_DEEP),
      0,
      3
    )
  );

const tanto = () =>
  tilt(
    45,
    shape(
      R(40.5, 10, 15, 76, 7),
      "#2b2b33",
      shine(R(43, 16, 3, 60, 1.5), 0.3) + flat(R(38, 24, 20, 6), GOLD) + flat(R(38, 70, 20, 6), GOLD)
    ) + shape(C(48, 44, 4.5), RED, "", 2.5)
  ) +
  tilt(
    -45,
    shape("M41 50L41 14Q43 2 53 -6L55 50Z", "#eef3f9", flat("M41 50L41 14Q43 2 53 -6L47 50Z", "#9aa7b8")) +
      shape(R(40, 49, 16, 6, 1), GOLD) +
      shape(
        R(42, 55, 12, 32, 4),
        "#2f3b66",
        flat("M48 58l4 5l-4 5l-4 -5ZM48 68l4 5l-4 5l-4 -5ZM48 78l4 5l-4 5l-4 -5Z", CREAM)
      )
  );

const kanabo = () =>
  tilt(
    40,
    [10, 23, 36, 49].map((y) => shape(`M38 ${y}L24 ${y + 5}L38 ${y + 10}Z`, STEEL) + shape(`M58 ${y}L72 ${y + 5}L58 ${y + 10}Z`, STEEL_MID)).join("") +
      shape(
        "M42 96L40 62L33 14Q33 2 48 0Q63 2 63 14L56 62L54 96Z",
        "#4a3d58",
        shadeRight(50, 0.28) + shine(R(37, 8, 4, 44, 2), 0.28)
      ) +
      [15, 28, 41, 54].map((y) => shape(C(43, y, 2.8), STEEL, "", 2) + shape(C(53, y, 2.8), STEEL, "", 2)).join("") +
      shape(R(40.5, 66, 15, 22, 3), RED_DEEP, shadeRight()) +
      mark("M42 73h12") +
      mark("M42 81h12") +
      shape(C(48, 93, 5.5), GOLD)
  );

const bow = () =>
  tilt(
    -24,
    fit(
      0.84,
      cord("M64 4Q14 48 64 92", WOOD, 7) +
      cord("M64 4q7 -5 10 1", WOOD, 5) +
      cord("M64 92q7 5 10 -1", WOOD, 5) +
      cord("M40.2 39Q38.6 48 40.2 57", RED, 9) +
      cord("M84 48H16", WOOD_LIGHT, 3) +
      shape("M2 48L19 39L16 48L19 57Z", STEEL) +
      shape("M74 48l7 -9h10l-6 9l6 9h-10Z", RED) +
      mark("M70 6L80 48L70 90", 2, CREAM),
      -5,
      0
    )
  );

/**
 * The crossbow is the one weapon that must NOT read as `bow`: it is a CROSS,
 * so the prod stays wide and shallow, the stock stays upright, and the whole
 * thing is barely tilted. The first draft was a 45-degree longbow with a stick
 * across it and the two were indistinguishable at 48px.
 */
const crossbow = () =>
  tilt(
    -14,
    shape(R(41.5, 12, 13, 82, 4), WOOD, shadeRight(48) + shine(R(43.5, 18, 3, 42, 1.5), 0.35)) +
      shape("M45 60L33 78L46 73Z", IRON) +
      grip(40.5, 70, 15, 20, WOOD_DARK) +
      cord("M4 36Q48 21 92 36", "#8a5426", 9) +
      shape(R(33, 25, 30, 13, 4), IRON, shadeRight(48, 0.2) + shine(R(37, 28, 16, 3, 1.5), 0.5)) +
      cord("M7 34L48 56L89 34", CREAM, 2.2) +
      cord("M48 30V12", STEEL_MID, 4) +
      shape("M48 -4L58 20L48 14L38 20Z", STEEL, shadeRight()) +
      shape(C(48, 56, 5.5), GOLD, shadeRound(48, 56, 5.5))
  );

const kunai = () =>
  tilt(
    -40,
    cord("M56 92Q80 84 72 66Q68 56 80 50", RED, 4.5) +
      shape(
        "M48 -8L66 32L48 54L30 32Z",
        "#c3ced9",
        flat("M48 -8L30 32L48 54Z", "#eef3f9") + shine("M45 2L35 31L45 46Z", 0.5) + shade("M48 -8L66 32L48 54Z", 0.14)
      ) +
      mark("M48 -2V52", 2) +
      shape(R(42.5, 52, 11, 24, 3), CREAM, shadeRight() + mark("M42.5 58l11 5M42.5 66l11 5", 2.2)) +
      `<circle cx="48" cy="86" r="9" fill="none" stroke="${INK}" stroke-width="11"/>` +
      `<circle cx="48" cy="86" r="9" fill="none" stroke="#c3ced9" stroke-width="5.5"/>`
  );

/* ------------------------------------------------- attack, v20 perk weapons */

const VENOM = "#7be03c";
const VENOM_DEEP = "#3f9a1e";
const ICE = "#c9eeff";
const ICE_DEEP = "#5fb2ec";
const SCALE = "#8fc23c";
const SCALE_DEEP = "#4f7a1e";

/** A falling drop, point up, `r` wide at the belly. */
const DROP = (x: number, y: number, r: number) =>
  `M${x} ${n(y - r * 1.7)}C${n(x + r * 0.4)} ${n(y - r * 0.6)} ${x + r} ${n(y - r * 0.2)} ${x + r} ${n(y + r * 0.4)}` +
  `A${r} ${r} 0 0 1 ${x - r} ${n(y + r * 0.4)}C${x - r} ${n(y - r * 0.2)} ${n(x - r * 0.4)} ${n(y - r * 0.6)} ${x} ${n(y - r * 1.7)}Z`;
const drop = (x: number, y: number, r: number, fill: string) =>
  shape(DROP(x, y, r), fill, shine(E(x - r * 0.35, y + r * 0.1, r * 0.22, r * 0.45), 0.7), 2.5);

/** A snake's fang made a dagger: a hooked ivory blade, a scaled green grip, venom off the point. */
const viperfang = () =>
  move(
    -6,
    4,
    fit(
      0.9,
      tilt(
        32,
        shape(
          "M39 60C34 34 40 12 57 -6C53 14 59 38 57 60Z",
          "#f4ead0",
          flat("M46 56C44 38 47 20 54 6L53 22C51 32 51 44 51 56Z", VENOM) +
            shadeRight(52, 0.16) +
            shine("M42 52C41 36 43 20 50 4L51 9C46 22 45 36 45.5 52Z", 0.6)
        ) +
          shape("M30 57Q48 51 66 57L64 66Q48 61 32 66Z", VENOM_DEEP) +
          shape(
            R(41.5, 63, 13, 22, 4),
            "#2f6b3a",
            flat("M48 65l5 4l-5 4l-5 -4ZM48 75l5 4l-5 4l-5 -4Z", SCALE) + shadeRight(48, 0.2)
          ) +
          shape("M48 83Q58 85 57 93Q48 101 39 93Q38 85 48 83Z", VENOM_DEEP, dot(44, 90, 1.8, "#ffe680") + dot(52, 90, 1.8, "#ffe680"))
      )
    )
  ) +
  drop(77, 30, 5.5, VENOM) +
  drop(82, 47, 3.8, VENOM);

/** A straight sword cut from ice: crystal edges, a frost-blue guard, a crystal pommel. */
const frostblade = () =>
  fit(
    0.9,
    tilt(
      -40,
      shape(
        "M48 -8L58 8L55 16L60 24L55 32L59 40L56 60L40 60L37 40L41 32L36 24L41 16L38 8Z",
        ICE,
        flat(R(46.4, 6, 3.2, 52, 1.6), ICE_DEEP) +
          shadeRight(48, 0.14) +
          shine("M44 4L40 14L44 22L40 30L43 38L42 56L45 56L46 4Z", 0.75)
      ) +
        shape("M22 57L35 54L48 59L61 54L74 57L66 67L48 63L30 67Z", "#2a78c0", shadeRight(48, 0.2)) +
        grip(43, 64, 10, 22, "#2f3b66") +
        shape("M48 84L55 91L48 100L41 91Z", ICE, shadeRight())
    ),
    0,
    2
  ) +
  sparkle(70, 20, 10, WHITE) +
  sparkle(84, 40, 6, ICE) +
  sparkle(24, 64, 6, ICE);

/** A whip that is a snake: a wooden handle, the lash coiling up to a fanged head. */
const WHIP_LASH = "M27 66C32 44 54 34 70 42C86 50 86 74 68 80C50 86 40 70 48 58C56 48 70 52 72 40C74 30 68 24 62 20";
const whipHead = () =>
  `<g transform="translate(58 16) rotate(-48)">` +
  cord("M0 -11V-17M0 -17l-3 -4M0 -17l3 -4", RED, 2) +
  shape(
    "M0 -14Q10 -12 11 0Q10 10 0 11Q-10 10 -11 0Q-10 -12 0 -14Z",
    SCALE,
    flat(E(0, 4, 7, 5), "#d9ec9a") + shine(E(-4, -6, 2.2, 4), 0.6) + shade(R(2, -20, 20, 40), 0.18)
  ) +
  dot(-4.5, -3, 2.4, "#ffe680") +
  dot(4.5, -3, 2.4, "#ffe680") +
  dot(-4.5, -3, 1.1, INK) +
  dot(4.5, -3, 1.1, INK) +
  `</g>`;
const whip = () =>
  fit(
    0.94,
    tilt(28, shape(R(15, 62, 11, 32, 4), WOOD_DARK, shadeRight(20.5) + mark("M16 72h9M16 80h9", 2)) + shape(R(13, 58, 15, 7, 2.5), GOLD), 20.5, 78) +
      `<path d="${WHIP_LASH}" fill="none" ${STROKE} stroke-width="14"/>` +
      `<path d="${WHIP_LASH}" fill="none" stroke="${SCALE}" stroke-width="9" stroke-linecap="round"/>` +
      `<path d="${WHIP_LASH}" fill="none" stroke="${SCALE_DEEP}" stroke-width="4" stroke-dasharray="3 7" stroke-linecap="round"/>` +
      whipHead(),
    1,
    1
  );

/** A dark hooked blade with a red edge, and the drop it drew. */
const leechblade = () =>
  move(
    6,
    2,
    fit(
      0.86,
      tilt(
        -30,
        shape(
          "M40 62C36 40 32 20 30 -4C50 10 62 36 57 62Z",
          "#3b2f45",
          shadeRight(46, 0.22) +
            flat("M30 -4C50 10 62 36 57 62L51 62C54 38 45 16 30 -4Z", "#d9cfe6") +
            flat("M30 -4C44 6 52 18 56 30L49 32C46 20 40 8 30 -4Z", RED) +
            shine("M36 52C35 36 33 18 32 4L35 6C37 20 39 36 40 52Z", 0.35)
        ) +
          mark("M32 6l-5 6M35 18l-6 5M37 30l-6 4M38 42l-6 3", 2.4) +
          shape(E(48.5, 63, 15, 5), RED_DEEP) +
          shape(R(42, 66, 13, 24, 3.5), "#2b2b33", mark("M42 73h13M42 81h13", 2.2, RED_DEEP) + shadeRight(48.5, 0.2)) +
          shape(C(48.5, 93, 5.5), RED_DEEP)
      )
    )
  ) +
  drop(14, 36, 6.5, RED) +
  drop(10, 56, 4, RED);

/* ------------------------------------------------------------------- defend */

const buckler = () =>
  shape(
    C(48, 48, 40),
    WOOD_DARK,
    flat(C(48, 48, 31), "#c98a4b") + shadeRound(48, 48, 40) + shine("M18 40A31 31 0 0 1 40 18L43 24A25 25 0 0 0 24 42Z", 0.4)
  ) +
  mark(C(48, 48, 31), 2) +
  `<circle cx="48" cy="48" r="24" fill="none" stroke="${WOOD_DARK}" stroke-width="2.4" stroke-dasharray="5 4"/>` +
  [0, 1, 2, 3, 4, 5, 6, 7]
    .map((i) => {
      const a = (Math.PI * 2 * i) / 8 + Math.PI / 8;
      return shape(C(n(48 + Math.sin(a) * 35.5), n(48 - Math.cos(a) * 35.5), 3), GOLD, "", 2);
    })
    .join("") +
  shape(C(48, 48, 12), STEEL_MID, shadeRound(48, 48, 12) + shine(C(44, 44, 3.5), 0.8));

const ironshield = () =>
  shape(
    "M12 12Q48 0 84 12L84 46Q82 78 48 94Q14 78 12 46Z",
    STEEL_MID,
    flat("M21 20Q48 10 75 20L75 46Q73 71 48 84Q23 71 21 46Z", IRON) +
      flat(R(43, 0, 10, 96), STEEL) +
      flat(R(0, 36, 96, 10), STEEL) +
      shadeRight(48, 0.18) +
      shine("M16 16Q30 11 40 10L40 14Q30 15 17 20Z", 0.7)
  ) +
  [
    [22, 22],
    [74, 22],
    [26, 62],
    [70, 62],
  ]
    .map(([x, y]) => shape(C(x, y, 2.8), STEEL, "", 2))
    .join("") +
  shape(C(48, 41, 8), GOLD, shadeRound(48, 41, 8));

const strawhat = () =>
  cord("M26 72Q34 98 48 86Q62 98 70 72", RED, 3) +
  shape(
    "M2 66L43 16Q48 10 53 16L94 66Q48 86 2 66Z",
    STRAW,
    shade("M48 12L100 70L62 90Z", 0.16) +
      mark("M48 14L18 72M48 14L34 78M48 14L48 80M48 14L62 78M48 14L78 72", 1.8, "#a8842a") +
      mark("M30 38Q48 46 66 38M17 54Q48 68 79 54", 1.8, "#a8842a") +
      shine("M40 24L22 48L27 50Z", 0.45)
  ) +
  shape(R(43, 8, 10, 9, 3), "#a8842a");

const towershield = () =>
  tilt(
    -8,
    shape(
      "M22 16Q48 0 74 16L74 84Q48 98 22 84Z",
      STEEL_MID,
      flat("M29.5 21Q48 9 66.5 21L66.5 80Q48 90 29.5 80Z", "#2f6fe0") +
        flat(R(29.5, 28, 37, 6), STEEL) +
        flat(R(29.5, 68, 37, 6), STEEL) +
        shadeRight(48, 0.2) +
        shine(R(33, 36, 5, 30, 2.5), 0.4)
    ) +
      shape(BURST(48, 48, 12, 6, 4), GOLD, "", 2.5) +
      shape(C(48, 48, 4), GOLD_DEEP, "", 2)
  );

const spikeshield = () => {
  let spikes = "";
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const tip = [48 + Math.sin(a) * 47, 48 - Math.cos(a) * 47];
    const l = [48 + Math.sin(a - 0.2) * 30, 48 - Math.cos(a - 0.2) * 30];
    const r = [48 + Math.sin(a + 0.2) * 30, 48 - Math.cos(a + 0.2) * 30];
    spikes += shape(`M${n(l[0])} ${n(l[1])}L${n(tip[0])} ${n(tip[1])}L${n(r[0])} ${n(r[1])}Z`, STEEL);
  }
  return (
    spikes +
    shape(
      C(48, 48, 33),
      IRON,
      flat(C(48, 48, 25), "#c93c3c") + shadeRound(48, 48, 33) + shine("M22 42A27 27 0 0 1 42 22L44 27A22 22 0 0 0 27 43Z", 0.45)
    ) +
    mark(C(48, 48, 25), 2) +
    shape(BURST(48, 48, 15, 5, 4), STEEL, shade("M48 30L66 48L48 66Z", 0.25))
  );
};

const umbrella = () =>
  tilt(
    18,
    cord("M48 40V90", "#c9a15a", 4) +
      shape(R(44.5, 84, 7, 10, 3), WOOD_DARK) +
      shape(
        "M2 54Q6 12 48 8Q90 12 94 54Q86 46 78.7 54Q71 46 63.3 54Q55.7 46 48 54Q40.3 46 32.7 54Q25 46 17.3 54Q9.7 46 2 54Z",
        RED,
        flat(R(0, 32, 96, 8), CREAM) +
          shade("M48 8L100 0L100 60L63 56Z", 0.18) +
          mark("M48 8L17.3 54M48 8L32.7 54M48 8V54M48 8L63.3 54M48 8L78.7 54", 1.8, RED_DEEP)
      ) +
      shape(R(45.5, 1, 5, 9, 2), "#2b2b33", "", 2.5)
  );

const gauntlets = () =>
  [
    R(25, 16, 11, 32, 5.5),
    R(37, 8, 11, 36, 5.5),
    R(49, 10, 11, 36, 5.5),
    R(61, 18, 11, 30, 5.5),
  ]
    .map((d) => shape(d, STEEL, shade(R(0, 30, 96, 30), 0.14)))
    .join("") +
  mark("M27 30h7M39 24h7M51 25h7M63 31h7") +
  shape("M70 52Q86 46 88 32Q82 24 75 32L66 44Z", STEEL_MID) +
  shape(R(25, 38, 47, 30, 9), STEEL_MID, shadeRight(54, 0.16) + shine(R(29, 42, 22, 4, 2), 0.6)) +
  [33, 43.5, 54, 64.5].map((x) => shape(`M${x - 4} 45L${x} 37L${x + 4} 45Z`, GOLD, "", 2)).join("") +
  shape("M28 96L24 68L72 68L68 96Z", IRON, shadeRight(54, 0.2)) +
  shape(R(21, 63, 54, 9, 3), GOLD, shadeRight(54, 0.18));

const doorplank = () =>
  tilt(
    8,
    shape(
      "M20 8Q20 5 23 5L58 5L63 14L76 11L76 88Q76 91 73 91L23 91Q20 91 20 88Z",
      "#a8652e",
      flat(R(38.5, 0, 18.5, 96), "#bf7a3c") +
        mark("M38.5 0V96M57 0V96", 2) +
        shadeRight(62, 0.18) +
        flat(R(0, 17, 96, 9), "#5b6470") +
        flat(R(0, 69, 96, 9), "#5b6470") +
        mark("M0 17h96M0 26h96M0 69h96M0 78h96", 2)
    ) +
      mark("M30 5l4 9l-5 7l4 8", 2) +
      [26, 48, 70].map((x) => dot(x, 21.5, 2, STEEL) + dot(x, 73.5, 2, STEEL)).join("") +
      `<circle cx="64" cy="49" r="5.5" fill="none" stroke="${INK}" stroke-width="6.5"/>` +
      `<circle cx="64" cy="49" r="5.5" fill="none" stroke="${GOLD}" stroke-width="3"/>`
  );

/* ------------------------------------------------- defend, v19.2 big guards */

/** A kite shield of oak planks: wood like the buckler, shaped like the iron one. */
const oakshield = () => {
  const kite = "M14 12Q48 2 82 12L80 50Q76 80 48 94Q20 80 16 50Z";
  return (
    shape(
      kite,
      "#b87a40",
      flat(R(35, 0, 13, 96), "#c98a4b") +
        flat(R(61, 0, 14, 96), "#c98a4b") +
        mark("M35 0V96M48 0V96M61 0V96", 2, WOOD_DARK) +
        mark("M24 30q4 6 0 12M54 60q4 6 0 12M68 22q-4 6 0 12", 1.6, WOOD_DARK) +
        shadeRight(52, 0.18) +
        shine("M20 18Q30 13 40 11L40 15Q30 17 21 22Z", 0.5)
    ) +
    `<path d="${kite}" fill="none" stroke="${IRON}" stroke-width="4" transform="translate(48 50) scale(0.86) translate(-48 -50)"/>` +
    shape(C(48, 44, 10), STEEL_MID, shadeRound(48, 44, 10) + shine(C(45, 41, 2.8), 0.8))
  );
};

/** A samurai helmet: iron dome, flared neck guard, gold horns. */
const helmet = () =>
  shape("M48 26L26 2L33 -1L48 18L63 -1L70 2Z", GOLD, shade("M48 0L100 0L100 40L48 40Z", 0.18), 2.8) +
  shape(
    "M10 60Q6 80 16 90L80 90Q90 80 86 60Z",
    "#3a3f52",
    mark("M8 70Q48 78 88 70M10 80Q48 88 86 80", 2.2, STEEL_MID) + shadeRight(60, 0.2)
  ) +
  shape(
    "M18 62Q16 22 48 18Q80 22 78 62Z",
    IRON,
    mark("M30 60Q28 32 44 21M48 60V19M66 60Q68 32 52 21", 2, "#4a5260") +
      shadeRight(58, 0.2) +
      shine("M24 50Q24 30 38 24L40 28Q30 34 29 50Z", 0.45)
  ) +
  shape("M6 60Q48 52 90 60L86 68Q48 60 10 68Z", STEEL_MID, shine(R(14, 58, 60, 2.5, 1.2), 0.6)) +
  shape(C(48, 22, 5), GOLD, "", 2.5);

/** Samurai chest armor: lacquered plates in rows, laced red, with shoulder guards. */
const armor = () => {
  const plates = "M24 18H72L78 34L74 88Q48 96 22 88L18 34Z";
  return (
    shape(R(4, 20, 18, 40, 4), "#3a3f52", mark("M6 32h14M6 44h14", 2, RED) + shadeRight(14, 0.18)) +
    shape(R(74, 20, 18, 40, 4), "#3a3f52", mark("M76 32h14M76 44h14", 2, RED) + shadeRight(84, 0.18)) +
    shape(
      plates,
      "#3a3f52",
      [34, 48, 62, 76].map((y) => flat(R(0, y, 96, 3), STEEL_MID)).join("") +
        [30, 42, 54, 66].map((x) => mark(`M${x} 30V90`, 2.2, RED)).join("") +
        shadeRight(52, 0.2) +
        shine(R(26, 22, 44, 5, 2.5), 0.3)
    ) +
    shape("M34 6H62L66 20Q48 26 30 20Z", GOLD, shade(R(48, 0, 30, 30), 0.18)) +
    shape(C(48, 28, 4.5), RED, "", 2.2)
  );
};

/** A straw rice sack (tawara) lying on its side, tied with rope. */
const ricesack = () =>
  shape(
    R(8, 26, 80, 50, 24),
    STRAW,
    mark("M20 30Q48 34 76 30M18 44Q48 48 78 44M18 58Q48 62 78 58M20 72Q48 76 76 72", 1.8, "#a8842a") +
      shade(R(0, 56, 96, 30), 0.14) +
      shine(R(22, 32, 40, 4, 2), 0.4)
  ) +
  shape(E(16, 51, 9, 22), "#d6ae45", flat(E(16, 51, 5, 14), "#bf9538")) +
  shape(E(80, 51, 9, 22), "#d6ae45", flat(E(80, 51, 5, 14), "#bf9538")) +
  cord("M34 24Q30 51 34 78", WOOD_DARK, 3.5) +
  cord("M48 23V79", WOOD_DARK, 3.5) +
  cord("M62 24Q66 51 62 78", WOOD_DARK, 3.5);

/** The biggest guard: a wide red wall shield, steel-rimmed, with a gold crest. */
const greatshield = () =>
  shape(
    "M12 12Q48 0 84 12L88 80Q48 98 8 80Z",
    STEEL_MID,
    flat("M20 19Q48 10 76 19L79 76Q48 90 17 76Z", "#b8332a") +
      shadeRight(48, 0.2) +
      shine("M16 16Q30 11 40 10L40 14Q30 15 18 20Z", 0.7)
  ) +
  [
    [20, 20],
    [76, 20],
    [18, 74],
    [78, 74],
    [48, 12],
    [48, 88],
  ]
    .map(([x, y]) => shape(C(x, y, 2.8), STEEL, "", 2))
    .join("") +
  shape("M48 26L66 48L48 70L30 48Z", GOLD, shade("M48 26L66 48L48 70Z", 0.2)) +
  shape(C(48, 48, 6), GOLD_DEEP, shine(C(46, 46, 1.8), 0.7), 2.5);

/** A temple bell, big enough to hide under: bronze, banded, studded on top. */
const templebell = () =>
  `<circle cx="48" cy="9" r="6" fill="none" stroke="${INK}" stroke-width="7.5"/>` +
  `<circle cx="48" cy="9" r="6" fill="none" stroke="${GOLD_DEEP}" stroke-width="3.5"/>` +
  shape(
    "M26 22Q26 14 34 14H62Q70 14 70 22L74 76Q76 84 86 86L86 92H10L10 86Q20 84 22 76Z",
    "#b87a3a",
    flat(R(0, 44, 96, 4), "#7e4f22") +
      flat(R(0, 68, 96, 4), "#7e4f22") +
      mark("M48 44V72", 2, "#7e4f22") +
      [30, 38, 58, 66].map((x) => dot(x, 24, 2.2, "#7e4f22") + dot(x, 33, 2.2, "#7e4f22")).join("") +
      shadeRight(56, 0.2) +
      shine(R(30, 48, 4, 18, 2), 0.4)
  ) +
  shape(C(38, 58, 5), GOLD, "", 2.2);

/** A wooden crate to duck behind: planks, a cross brace, iron corners. */
const crate = () =>
  shape(
    R(10, 12, 76, 76, 4),
    "#c98a4b",
    [30, 48, 66].map((x) => mark(`M${x} 12V88`, 2, WOOD_DARK)).join("") +
      flat("M20 80L76 24L76 16L68 16L12 72L12 80Z", "#a8652e") +
      mark("M20 80L76 24M12 72L68 16", 2, WOOD_DARK) +
      shadeRight(60, 0.16) +
      shine(R(14, 16, 4, 60, 2), 0.3)
  ) +
  mark(R(18, 20, 60, 60), 2.4, WOOD_DARK) +
  [
    [10, 12],
    [86, 12],
    [10, 88],
    [86, 88],
  ]
    .map(([x, y]) => shape(R(x - 7, y - 7, 14, 14, 3), IRON, dot(x - 2, y - 2, 1.6, STEEL), 2.5))
    .join("");

/* ------------------------------------------------- defend, v20 perk guards */

const BAMBOO = "#9ccf4e";
const BAMBOO_DRY = "#d9c46a";

/** One bamboo pole, cut on a slant at the top, with two joints. */
const bamboo = (x: number, top: number, bottom: number, joints: readonly number[]) =>
  shape(
    `M${x} ${top + 5}L${x + 12} ${top}L${x + 12} ${bottom}Q${x + 6} ${bottom + 3} ${x} ${bottom}Z`,
    BAMBOO,
    shade(R(x + 8, top - 5, 8, bottom - top + 12), 0.2) + shine(R(x + 2.5, top + 8, 2.5, bottom - top - 14, 1.2), 0.45)
  ) + joints.map((y) => mark(`M${x} ${y}h12`, 2.4, LEAF_DARK)).join("");

/** A screen of green bamboo poles lashed to two dry cross poles, still in leaf. */
const bambooguard = () =>
  bamboo(12, 14, 88, [36, 62]) +
  bamboo(27, 8, 90, [30, 58]) +
  bamboo(42, 4, 91, [26, 54]) +
  bamboo(57, 10, 90, [34, 62]) +
  bamboo(72, 16, 88, [40, 64]) +
  [30, 70]
    .map(
      (y) =>
        shape(R(4, y - 5, 88, 10, 5), BAMBOO_DRY, shade(R(0, y + 1, 96, 6), 0.18) + shine(R(8, y - 3, 30, 2.5, 1.2), 0.5)) +
        [26, 41, 56, 71].map((x) => mark(`M${x - 3} ${y - 6}l6 12M${x + 3} ${y - 6}l-6 12`, 2.6, RED_DEEP)).join("")
    )
    .join("") +
  shape("M66 13Q68 0 84 -1Q80 12 66 13Z", LEAF_LIGHT, mark("M68 12Q74 5 82 1", 1.6, LEAF_DARK), 2.5) +
  shape("M68 15Q80 7 94 12Q82 22 68 15Z", LEAF, "", 2.5);

/** A folded iron war fan (tessen): ribbed steel, a red sun, a gold rivet and a tassel. */
const warfan = () =>
  cord("M60 78Q72 78 74 84", RED, 3.5) +
  shape("M68 83L79 82L81 93L70 94Z", RED, mark("M72.5 85l1 7M76.5 84.5l1 7", 1.5, RED_DEEP), 2.5) +
  fit(
    0.96,
    tilt(
      -28,
      shape(
        "M43 92L29 16Q30 8 37 8Q42 4 48 6Q54 4 59 8Q66 8 67 16L53 92Z",
        "#3a3f52",
        flat("M43 92L29 16Q30 8 37 8L38 12Z", STEEL_MID) +
          flat("M53 92L67 16Q66 8 59 8L58 12Z", STEEL_MID) +
          mark("M48 90L38 10M48 90L48 8M48 90L58 10", 1.8, "#22263a") +
          shadeRight(50, 0.2) +
          shine("M34 18L44 84L42 84L31 20Z", 0.4)
      ) +
        shape(C(48, 28, 9), RED, "", 2.5) +
        shape(C(48, 87, 5.5), GOLD, shine(C(46.5, 85.5, 1.6), 0.7), 2.5),
      48,
      56
    ),
    -2,
    -6
  );

/** A tortoise tucked into its shell: a domed back of hex plates, green head and feet. */
const TURTLE_SKIN = "#9ccf6a";
const turtleshell = () => {
  const hex = (cx: number, cy: number, r: number) => {
    let d = "";
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      d += `${i === 0 ? "M" : "L"}${n(cx + Math.sin(a) * r)} ${n(cy - Math.cos(a) * r)}`;
    }
    return `${d}Z`;
  };
  const spokes = [0, 1, 2, 3, 4, 5]
    .map((i) => {
      const a = (Math.PI / 3) * i;
      return `M${n(48 + Math.sin(a) * 12)} ${n(52 - Math.cos(a) * 12)}L${n(48 + Math.sin(a) * 40)} ${n(52 - Math.cos(a) * 40)}`;
    })
    .join("");
  return (
    [
      [18, 30, -40],
      [78, 30, 40],
      [18, 76, 40],
      [78, 76, -40],
    ]
      .map(([x, y, deg]) => tilt(deg, shape(E(x, y, 7, 11), TURTLE_SKIN), x, y))
      .join("") +
    shape("M44 86L48 96L52 86Z", TURTLE_SKIN, "", 2.5) +
    shape(E(48, 13, 10, 11), TURTLE_SKIN, shine(E(44, 9, 2.5, 3.5), 0.5)) +
    dot(43.5, 11, 2.4, INK) +
    dot(52.5, 11, 2.4, INK) +
    shape(
      E(48, 52, 38, 35),
      "#7a4a1e",
      flat(E(48, 52, 31, 28), "#c9893a") +
        flat(hex(48, 52, 12), "#e0a957") +
        mark(hex(48, 52, 12), 2.4, "#5a3410") +
        mark(spokes, 2.4, "#5a3410") +
        mark(E(48, 52, 31, 28), 2.4, "#5a3410") +
        shadeRound(48, 52, 36, 0.2) +
        shine("M22 40Q28 26 40 22L42 26Q31 30 26 42Z", 0.5)
    )
  );
};

/* --------------------------------------------------------------------- heal */

const bandages = () =>
  shape("M66 68Q88 72 84 86Q74 98 46 90L49 78Q68 86 72 80Q72 74 60 72Z", "#f3e2bf") +
  shape(
    "M32 18L68 18Q84 18 84 45Q84 72 68 72L32 72Z",
    WHITE,
    shade(R(0, 56, 96, 20), 0.14) + flat(R(56, 32, 8, 26, 1.5), RED) + flat(R(47, 41, 26, 8, 1.5), RED)
  ) +
  shape(E(32, 45, 15, 27), "#f3e2bf", shade("M32 18a15 27 0 0 1 0 54Z", 0.12)) +
  mark(E(32, 45, 9, 17), 2, "#b8a27a") +
  shape(E(32, 45, 3.5, 7), "#8a6a3c", "", 2.5);

const salve = () =>
  cord("M58 40L78 8", WOOD_LIGHT, 5) +
  shape(
    "M20 44Q16 86 34 90L62 90Q80 86 76 44Z",
    "#f3e2bf",
    flat(R(0, 58, 96, 18), "#3f9fd8") + shadeRight(56, 0.16) + shine(R(25, 50, 5, 30, 2.5), 0.6)
  ) +
  shape(`M48 60Q60 62 58 76Q46 76 48 60Z`, LEAF, "", 2.5) +
  shape(E(48, 44, 29, 10), "#e0cc9f") +
  shape(E(48, 44, 22, 6.5), LEAF, shine(E(40, 42, 6, 1.6), 0.6), 2.5) +
  shape("M38 43Q38 26 50 20Q49 30 58 33Q63 40 57 45Q48 48 38 43Z", LEAF_LIGHT, shine(E(45, 32, 2, 4), 0.7), 2.5);

const riceball = () =>
  shape(
    "M48 6Q59 6 67 22L88 62Q96 84 74 88L22 88Q0 84 8 62L29 22Q37 6 48 6Z",
    WHITE,
    shade("M70 0L100 0L100 100L84 100Z", 0.12) +
      [
        [36, 34],
        [58, 30],
        [26, 54],
        [70, 54],
        [48, 46],
        [20, 72],
        [76, 74],
      ]
        .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3" ry="1.8" fill="#d8ceb6" transform="rotate(-30 ${x} ${y})"/>`)
        .join("")
  ) +
  shape("M30 56L66 56L69 88L27 88Z", "#22372c", shine(R(33, 59, 5, 24, 2.5), 0.22) + shade(R(56, 50, 20, 40), 0.3)) +
  shape(C(48, 28, 6), RED, shine(C(46, 26, 1.8), 0.7), 2.5);

const greentea = () =>
  cord("M36 28Q28 20 36 12Q44 4 36 -2", WHITE, 4) +
  cord("M60 30Q52 22 60 14Q68 6 60 0", WHITE, 4) +
  shape(E(48, 84, 34, 8), WOOD_DARK, shine(E(34, 82, 10, 1.8), 0.3)) +
  shape(
    "M18 42L24 74Q26 86 40 86L56 86Q70 86 72 74L78 42Z",
    "#eadcbc",
    flat(R(0, 56, 96, 11), LEAF_DARK) + shadeRight(58, 0.16) + shine(R(26, 48, 5, 30, 2.5), 0.6)
  ) +
  shape(E(48, 42, 30, 10), "#d6c49a") +
  shape(E(48, 42, 24, 6.5), "#8fd94f", shine(E(40, 40.5, 8, 1.6), 0.7), 2.5);

const sake = () =>
  tilt(
    14,
    shape(R(43, 8, 10, 18, 2), "#d9913a") +
      shape(R(40, 1, 16, 10, 3.5), WOOD_DARK) +
      shape(
        "M48 20Q33 20 33 35Q33 44 40 48Q20 55 20 73Q20 94 48 94Q76 94 76 73Q76 55 56 48Q63 44 63 35Q63 20 48 20Z",
        "#e39a3c",
        shade("M60 0L100 0L100 100L48 100Q70 90 66 66Q64 54 54 48Q62 40 60 0Z", 0.2) +
          shine(E(33, 70, 4.5, 11), 0.55) +
          shine(E(41, 32, 3, 6), 0.55)
      ) +
      cord("M37 48Q48 53 59 48", RED, 4) +
      cord("M59 49Q68 56 66 68", RED, 3) +
      shape(R(61, 66, 10, 15, 2.5), RED, mark("M64.5 70V80M67.5 70V80", 1.5, RED_DEEP))
  );

const herbs = () =>
  shape("M40 32Q20 24 18 4Q38 10 46 30Z", LEAF_DARK) +
  shape("M56 32Q76 24 78 4Q58 10 50 30Z", LEAF_LIGHT) +
  shape("M48 34Q34 16 48 -2Q62 16 48 34Z", LEAF) +
  mark("M48 4V30", 1.8, LEAF_DARK) +
  shape(
    "M26 42Q6 62 16 82Q24 94 48 94Q72 94 80 82Q90 62 70 42Q60 48 48 46Q36 48 26 42Z",
    "#cfa55a",
    shadeRight(62, 0.18) + shine(E(26, 66, 4, 10), 0.4)
  ) +
  shape("M27 43Q20 31 30 26Q40 35 48 29Q56 35 66 26Q76 31 69 43Q48 52 27 43Z", "#e0bd78") +
  cord("M28 43Q48 52 68 43", RED, 4) +
  shape("M48 60Q62 64 58 82Q40 80 48 60Z", LEAF, "", 2.5) +
  mark("M49 64Q54 72 56 79", 1.8, LEAF_DARK);

const dango = () =>
  tilt(
    38,
    cord("M48 -4V100", WOOD_LIGHT, 4) +
      shape(C(48, 16, 16), "#ff9fb8", shadeRound(48, 16, 16, 0.16) + shine(E(42, 9, 4, 6), 0.6)) +
      shape(C(48, 45, 16), WHITE, shadeRound(48, 45, 16, 0.14) + shine(E(42, 38, 4, 6), 0.7)) +
      shape(C(48, 74, 16), "#8fd94f", shadeRound(48, 74, 16, 0.16) + shine(E(42, 67, 4, 6), 0.6))
  );

const misosoup = () =>
  cord("M34 30Q26 22 34 14Q42 6 34 0", WHITE, 4) +
  cord("M60 28Q52 20 60 12Q68 4 60 -2", WHITE, 4) +
  shape(R(34, 82, 28, 10, 3), "#2b2b33") +
  shape(
    "M6 46Q8 86 40 88L56 88Q88 86 90 46Z",
    "#c8322f",
    flat(R(0, 60, 96, 6), GOLD) + shadeRight(60, 0.2) + shine("M14 54Q16 72 28 80L32 77Q22 70 20 54Z", 0.45)
  ) +
  shape(E(48, 46, 42, 12), "#2b2b33") +
  shape(
    E(48, 46, 36, 8.5),
    "#d9a25a",
    shine(E(34, 43, 10, 1.8), 0.45) +
      shape(R(40, 40, 9, 8, 1.5), WHITE, "", 2) +
      shape(R(54, 44, 9, 8, 1.5), WHITE, "", 2) +
      shape(C(30, 48, 3), LEAF, "", 1.8) +
      shape(C(68, 43, 3), LEAF, "", 1.8) +
      shape(C(47, 51, 2.6), LEAF_LIGHT, "", 1.8),
    2.5
  );

/* --------------------------------------------------- heal, v19.2 big heals */

const peach = () =>
  cord("M50 22Q52 12 58 8", WOOD_DARK, 3) +
  shape("M52 18Q62 2 82 8Q72 26 52 18Z", LEAF, mark("M54 17Q66 12 78 9", 1.6, LEAF_DARK)) +
  shape(
    "M48 90Q10 86 10 54Q10 24 38 22Q46 22 48 28Q50 22 58 22Q86 24 86 54Q86 86 48 90Z",
    "#ffc1a6",
    flat(E(66, 58, 24, 30), "#ff8a8a", 0.7) + shadeRound(48, 56, 38, 0.14) + shine(E(26, 44, 5, 10), 0.55)
  ) +
  mark("M48 30Q42 56 48 86", 2, "#e0707a");

const noodles = () =>
  cord("M36 28Q28 20 36 12Q44 4 36 -2", WHITE, 4) +
  cord("M60 30Q52 22 60 14Q68 6 60 0", WHITE, 4) +
  cord("M58 44L90 14", WOOD_LIGHT, 4) +
  cord("M52 46L82 8", WOOD_LIGHT, 4) +
  shape(R(34, 84, 28, 8, 3), "#2b2b33") +
  shape(
    "M6 48Q8 86 40 88L56 88Q88 86 90 48Z",
    WHITE,
    flat(R(0, 60, 96, 7), BLUE) + mark("M14 70l5 5l5 -5l5 5l5 -5l5 5l5 -5l5 5l5 -5l5 5l5 -5l5 5l5 -5", 1.8, BLUE) + shadeRight(60, 0.16)
  ) +
  shape(E(48, 48, 42, 11), "#2b2b33") +
  shape(
    E(48, 48, 36, 7.5),
    "#e8b04a",
    mark("M16 48q5 -5 10 0t10 0t10 0t10 0t10 0t10 0t10 0", 3, CREAM) +
      mark("M22 52q5 -4 10 0t10 0t10 0t10 0t10 0", 3, CREAM) +
      shape(E(64, 45, 6, 3.5), "#ff9fb8", "", 1.6),
    2.5
  );

/** A first-aid box: white, a carry handle, and a big green cross. */
const medbox = () =>
  `<path d="M34 30V18Q34 12 40 12H56Q62 12 62 18V30" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>` +
  `<path d="M34 30V18Q34 12 40 12H56Q62 12 62 18V30" fill="none" stroke="${WOOD_DARK}" stroke-width="4.5" stroke-linecap="round"/>` +
  shape(
    R(8, 28, 80, 60, 9),
    WHITE,
    flat(R(0, 28, 96, 12), RED) + shade(R(0, 70, 96, 20), 0.12) + shadeRight(70, 0.1) + mark("M8 40h80", 2)
  ) +
  shape("M42 46H54V56H64V68H54V78H42V68H32V56H42Z", LEAF, shine(R(44, 48, 3, 8, 1.5), 0.5), 2.5) +
  shape(R(44, 32, 8, 5, 2), GOLD, "", 2);

/** A clay teapot, ginger-brown, steaming. */
const gingertea = () =>
  cord("M40 22Q32 14 40 6Q48 -2 40 -6", WHITE, 4) +
  cord("M18 56Q2 50 4 36", "#a9622c", 7) +
  `<path d="M70 42Q92 42 88 62Q84 74 70 72" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/>` +
  `<path d="M70 42Q92 42 88 62Q84 74 70 72" fill="none" stroke="#a9622c" stroke-width="5" stroke-linecap="round"/>` +
  shape(
    "M48 30Q16 30 14 60Q14 88 48 90Q82 88 82 60Q80 30 48 30Z",
    "#c8743a",
    flat(R(0, 56, 96, 6), "#e8c45a") + shadeRound(48, 60, 34, 0.18) + shine(E(28, 56, 4, 12), 0.45)
  ) +
  shape(E(48, 32, 20, 6), "#a9622c") +
  shape(C(48, 25, 5), "#a9622c", shine(C(46, 23, 1.5), 0.6), 2.5) +
  shape("M44 70Q50 64 56 70Q54 78 48 80Q42 78 44 70Z", "#f2d38a", mark("M48 70v8", 1.4, "#a8842a"), 2);

/** A ginseng root with its leaves and red berries. */
const ginseng = () =>
  [-38, -14, 14, 38]
    .map((deg, i) =>
      tilt(deg, shape("M48 30Q38 16 48 0Q58 16 48 30Z", i % 2 ? LEAF_LIGHT : LEAF, mark("M48 4V28", 1.4, LEAF_DARK)), 48, 34)
    )
    .join("") +
  [
    [40, 26],
    [48, 22],
    [56, 26],
  ]
    .map(([x, y]) => shape(C(x, y, 3.6), RED, shine(C(x - 1, y - 1, 1), 0.7), 2))
    .join("") +
  shape(
    "M40 34Q56 32 58 44Q62 58 56 66L66 90Q60 94 56 88L50 74L46 88Q40 94 36 88L42 66Q34 56 38 44Q36 38 40 34Z",
    "#e8c88a",
    mark("M42 48q6 2 12 0M40 58q8 2 16 0", 1.8, "#b8925a") + shadeRight(52, 0.16) + shine(E(43, 50, 2, 6), 0.5)
  ) +
  mark("M60 60L74 66M36 62L22 70M58 80L70 86", 1.8, "#b8925a");

const sweetpotato = () =>
  cord("M36 28Q28 20 36 12Q44 4 36 -2", WHITE, 4) +
  cord("M58 30Q50 22 58 14Q66 6 58 0", WHITE, 4) +
  tilt(
    -24,
    shape(
      "M10 58Q10 40 30 36Q48 32 66 38Q88 44 88 58Q88 76 66 80Q48 84 30 80Q10 76 10 58Z",
      "#9c3f63",
      shadeRound(48, 58, 40, 0.18) + shine(E(30, 46, 10, 3), 0.4) + mark("M30 52q4 3 0 6M62 66q4 3 0 6M52 44q4 3 0 6", 1.8, "#6e2a45")
    ) +
      shape("M60 38Q76 42 82 50Q82 70 66 76Q56 60 60 38Z", "#f2c14e", shine(E(70, 50, 2, 6), 0.5), 2.5),
    48,
    58
  );

/** A round honey pot with a wooden dipper, dripping. */
const honeypot = () =>
  cord("M58 44L80 6", WOOD_LIGHT, 5) +
  shape(E(81, 8, 6, 5), WOOD_LIGHT, mark("M76 8h10", 1.6, WOOD_DARK), 2.5) +
  shape(
    "M22 40Q10 50 10 66Q10 92 48 92Q86 92 86 66Q86 50 74 40Z",
    "#e8a33a",
    flat(R(0, 60, 96, 7), RED) + shadeRound(48, 66, 38, 0.18) + shine(E(24, 64, 4, 12), 0.45)
  ) +
  shape(R(18, 30, 60, 12, 5), "#d18f1a", shine(R(22, 32, 36, 3, 1.5), 0.45)) +
  shape("M30 42Q30 54 34 54Q38 54 38 42ZM56 42Q56 50 59 50Q62 50 62 42Z", GOLD, "", 2.2) +
  shape(STAR4(48, 76, 7), CREAM, "", 2);

/* --------------------------------------------------- heal, v20 perk heals */

const PLUM = "#b02a5e";
const INDIGO = "#2f4fa8";

/** Five round petals around a gold eye: the plum blossom (ume). */
const blossom = (cx: number, cy: number, r: number, fill: string) =>
  [0, 1, 2, 3, 4]
    .map((i) => {
      const a = (Math.PI * 2 * i) / 5;
      return flat(C(n(cx + Math.sin(a) * r * 0.62), n(cy - Math.cos(a) * r * 0.62), n(r * 0.48)), fill);
    })
    .join("") + dot(cx, cy, n(r * 0.3), GOLD);

/** A blue-and-white sake flask of plum wine, with a ripe plum in front. */
const plumwine = () =>
  move(
    -9,
    0,
    shape(R(39, 2, 18, 10, 3.5), PLUM, shine(R(42, 4, 8, 2.5, 1.2), 0.5)) +
      shape(
        "M42 12H54L55 26Q76 36 76 62Q76 90 48 90Q20 90 20 62Q20 36 41 26Z",
        "#f6f1e4",
        flat(R(0, 30, 96, 6), INDIGO) +
          flat(R(0, 80, 96, 5), INDIGO) +
          blossom(40, 54, 13, "#f2a0bf") +
          blossom(60, 66, 9, "#f2a0bf") +
          shadeRound(48, 62, 30, 0.16) +
          shine(E(28, 60, 3.5, 12), 0.6)
      )
  ) +
  cord("M72 60Q72 52 77 48", WOOD_DARK, 2.5) +
  shape("M76 50Q82 38 94 40Q88 52 76 50Z", LEAF, mark("M78 49Q86 44 92 41", 1.4, LEAF_DARK), 2.5) +
  shape(
    "M72 62Q62 56 58 66Q54 80 64 88Q72 94 80 88Q90 80 86 66Q82 56 72 62Z",
    PLUM,
    shadeRound(72, 75, 15, 0.22) + shine(E(64, 70, 3, 5.5), 0.55)
  ) +
  mark("M72 63Q68 74 71 87", 1.8, "#7a1c40");

/** A hot-spring egg steaming in a little indigo bowl. */
const onsenegg = () =>
  cord("M30 30Q22 22 30 14Q38 6 30 -1", WHITE, 4) +
  cord("M66 30Q58 22 66 14Q74 6 66 -1", WHITE, 4) +
  shape(E(48, 62, 34, 9), "#2a3f78") +
  flat(E(48, 62, 29, 6.5), "#8fd3ef") +
  shape(E(48, 46, 18, 23), "#fff6e2", shade("M70 30L100 30L100 100L56 100Z", 0.14) + shine(E(41, 36, 4, 8), 0.8)) +
  shape(
    "M14 62Q16 92 48 92Q80 92 82 62Q66 70 48 70Q30 70 14 62Z",
    INDIGO,
    mark("M24 78q4 -4 8 0t8 0t8 0t8 0t8 0t8 0", 2.4, "#bfe3ff") + shadeRight(60, 0.2) + shine("M20 68Q24 82 32 86L34 83Q27 78 25 68Z", 0.4)
  ) +
  shape(R(36, 90, 24, 6, 2.5), "#2a3f78");

/** A lotus in full bloom rising out of a dark tea bowl. */
const LOTUS = "#ff9fc4";
const LOTUS_DEEP = "#e0609a";
const lotustea = () => {
  const petal = (deg: number, len: number, fill: string) =>
    tilt(deg, shape(`M48 50Q36 ${50 - len * 0.6} 48 ${50 - len}Q60 ${50 - len * 0.6} 48 50Z`, fill, shade(R(48, 0, 20, 60), 0.12)), 48, 50);
  return (
    shape(E(48, 88, 30, 6), WOOD_DARK) +
    shape(
      "M14 58L22 80Q26 88 38 88L58 88Q70 88 74 80L82 58Z",
      "#4a2f22",
      flat(R(0, 58, 96, 5), GOLD_DEEP) + flat("M30 66Q36 76 30 86L24 86Q20 76 30 66Z", "#7a4a2a") + shadeRight(60, 0.2)
    ) +
    shape(E(48, 58, 34, 7), "#e8b04a", shine(E(36, 57, 8, 1.5), 0.45)) +
    petal(-70, 30, LOTUS_DEEP) +
    petal(70, 30, LOTUS_DEEP) +
    petal(-38, 40, LOTUS) +
    petal(38, 40, LOTUS) +
    shape("M48 52Q32 30 48 4Q64 30 48 52Z", LOTUS, flat("M48 52Q40 30 48 10Q48 30 48 52Z", "#ffd0e2") + shine(E(43, 26, 1.8, 7), 0.5)) +
    shape(E(48, 52, 9, 4), GOLD, "", 2.5)
  );
};

/* ------------------------------------------------------------------ ability */

const focusherb = () =>
  cord("M48 94Q45 60 50 14", LEAF_DARK, 4) +
  shape("M47 72Q24 74 16 56Q38 50 48 66Z", LEAF) +
  shape("M49 62Q72 60 82 42Q60 38 49 54Z", LEAF_LIGHT) +
  shape("M48 46Q28 42 24 26Q44 24 49 38Z", LEAF_LIGHT) +
  shape("M50 36Q68 32 74 16Q56 14 50 28Z", LEAF) +
  shape("M50 20Q40 8 50 -4Q60 8 50 20Z", LEAF_LIGHT) +
  shape("M48 82Q32 70 28 82Q32 94 48 82Z", PURPLE) +
  shape("M48 82Q64 70 68 82Q64 94 48 82Z", "#9450e0") +
  shape(C(48, 82, 4.5), PURPLE) +
  sparkle(78, 72, 10) +
  sparkle(18, 30, 6);

const whetstone = () =>
  shape("M8 58L56 42L90 56L42 74Z", "#aab3bd", shine("M20 57L56 45L62 47.5L26 60Z", 0.5)) +
  shape("M8 58L42 74L42 92L8 76Z", "#77818d") +
  shape("M42 74L90 56L90 74L42 92Z", "#565f6a") +
  tilt(
    20,
    shape(R(2, 22, 28, 11, 4.5), WOOD_DARK) +
      shape("M30 20L92 20Q88 36 74 36L30 36Z", STEEL, shade("M30 30H96V40H30Z", 0.2) + shine(R(34, 22.5, 44, 3, 1.5), 0.8)) +
      shape(R(27, 19, 6, 18, 2), GOLD, "", 2.5),
    48,
    30
  ) +
  sparkle(72, 62, 9) +
  sparkle(86, 46, 5.5) +
  sparkle(58, 78, 5, "#ffb347");

const luckydie = () =>
  shape("M48 8L86 27L48 46L10 27Z", "#ffe08a", shine("M48 12L66 21L48 30L30 21Z", 0.35)) +
  shape("M10 27L48 46L48 92L10 71Z", GOLD) +
  shape("M48 46L86 27L86 71L48 92Z", GOLD_DEEP) +
  [
    [20, 43],
    [20, 56],
    [20, 69],
    [38, 52],
    [38, 65],
    [38, 78],
  ]
    .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.4" ry="4.2" fill="#5a2a0a"/>`)
    .join("") +
  [
    [57, 52],
    [67, 59],
    [77, 66],
  ]
    .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.4" ry="4.2" fill="#5a2a0a"/>`)
    .join("") +
  `<ellipse cx="48" cy="27" rx="7" ry="3.6" fill="#5a2a0a"/>` +
  sparkle(82, 12, 9, WHITE);

const smokebomb = () =>
  blob(
    [
      [16, 70, 12],
      [32, 82, 12],
      [54, 86, 10],
      [74, 80, 13],
      [86, 64, 8],
    ],
    "#c4bfd6"
  ) +
  shape(R(41, 14, 14, 12, 3), "#6a6f82") +
  shape(C(48, 50, 27), "#30303a", shadeRound(48, 50, 27, 0.35) + shine(E(38, 38, 5, 9), 0.35)) +
  cord("M48 14Q50 2 64 6", "#c9a15a", 3) +
  shape(BURST(70, 8, 11, 5, 6), "#ff8a2a", "", 2.5) +
  dot(70, 8, 3.2, "#ffe680");

const mirrorcharm = () => {
  const lobes: Array<readonly [number, number, number]> = [[48, 40, 30]];
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    lobes.push([n(48 + Math.sin(a) * 27), n(40 - Math.cos(a) * 27), 10]);
  }
  return tilt(
    10,
    shape(R(41, 70, 14, 24, 5), "#b97a12", shadeRight()) +
      shape(R(39, 78, 18, 6, 2), RED, "", 2.5) +
      blob(lobes, GOLD) +
      flat(C(48, 40, 29), GOLD_DEEP, 0.55) +
      shape(
        C(48, 40, 24),
        "#9fdcf5",
        shine("M26 56L54 14L62 14L34 56Z", 0.75) + shine("M44 64L70 26L73 26L47 64Z", 0.75) + shadeRound(48, 40, 24, 0.14)
      )
  );
};

const poisonvial = () =>
  shape(R(36, 0, 24, 13, 3.5), "#a8652e") +
  shape(
    "M40 12L40 34Q18 46 18 68Q18 94 48 94Q78 94 78 68Q78 46 56 34L56 12Z",
    "#dff5ee",
    flat(R(0, 50, 96, 50), "#6fdc3c") +
      flat(E(48, 50, 26, 3.5), "#4bb422") +
      shadeRight(62, 0.16) +
      shine(R(25, 52, 5, 26, 2.5), 0.6) +
      shine(C(66, 60, 3), 0.6) +
      shine(C(60, 84, 2.2), 0.6)
  ) +
  shape(R(35, 11, 26, 6, 3), "#dff5ee") +
  shape(R(42, 74, 12, 9, 2.5), WHITE, "", 2.5) +
  shape(C(48, 68, 10.5), WHITE, "", 2.5) +
  dot(44, 68, 2.8, INK) +
  dot(52, 68, 2.8, INK) +
  mark("M46 79v3M50 79v3", 1.6);

const secondwind = () =>
  cord("M26 18Q48 8 68 14", "#d8f3ff", 5) +
  cord("M4 40Q36 26 60 32Q80 38 75 52Q68 64 57 56Q52 47 61 44", "#bfeaff", 6) +
  cord("M2 64Q26 56 44 66Q58 74 51 84Q43 90 40 81", "#bfeaff", 6) +
  tilt(
    28,
    shape("M76 50Q92 66 78 94Q64 66 76 50Z", WHITE, shade("M77 50Q92 66 78 94Z", 0.14)) +
      mark("M76.5 54L78 92", 1.8, "#9a8f7a") +
      mark("M70.5 72l6 4M84 70l-6.5 5", 1.6, "#9a8f7a"),
    78,
    72
  );

const warhorn = () => {
  const stripes = flat("M-10 -10L30 -10L70 100L50 100Z", "#e08a3c", 0.9);
  return tilt(
    -8,
    cord("M30 44Q22 66 30 82", RED, 3) +
      shape(R(25, 78, 10, 15, 2.5), RED) +
      shape(R(-1, 15, 13, 10, 3), GOLD) +
      shape(C(16, 22, 7), "#f3e2bf", shade(R(16, 0, 20, 60), 0.12)) +
      shape(C(27, 29, 11), "#f3e2bf", flat(R(24, 0, 6, 60), "#e08a3c") + shadeRound(27, 29, 11, 0.14)) +
      shape(C(42, 39, 16), "#f3e2bf", flat(R(38, 0, 8, 80), "#e08a3c") + shadeRound(42, 39, 16, 0.14)) +
      shape(
        "M36 50Q40 24 66 26Q94 30 94 58Q94 86 68 88Q40 88 36 50Z",
        "#f3e2bf",
        stripes + shadeRound(64, 56, 32, 0.16) + shine("M46 40Q52 30 64 30L64 34Q54 34 49 42Z", 0.8)
      ) +
      tilt(-24, shape(E(70, 60, 13, 21), "#f2a0a0", flat(E(72, 62, 8, 15), "#b8505c")), 70, 60)
  );
};

const ironvow = () =>
  shape("M56 58L50 84L58 78L63 86L68 58Z", RED_DEEP) +
  shape(
    R(16, 18, 64, 58),
    CREAM,
    mark("M28 34v12M28 50v8M38 34v6M38 44v16M48 34v14M48 52v6", 2.6, "#6b5a4a") + shade(R(16, 26, 64, 5), 0.14)
  ) +
  shape(R(3, 14, 9, 12, 3), WOOD_DARK) +
  shape(R(84, 14, 9, 12, 3), WOOD_DARK) +
  shape(R(9, 12, 78, 16, 8), "#e6d2a4", shine(R(14, 15, 60, 3, 1.5), 0.6)) +
  shape(R(3, 68, 9, 12, 3), WOOD_DARK) +
  shape(R(84, 68, 9, 12, 3), WOOD_DARK) +
  shape(R(9, 66, 78, 16, 8), "#e6d2a4", shine(R(14, 69, 60, 3, 1.5), 0.6)) +
  shape(C(64, 52, 12), RED, flat(R(59, 47, 10, 10, 2), RED_DEEP) + shine(E(59, 45, 4, 2), 0.5));

const luckycharm = () =>
  tilt(
    -10,
    cord("M48 22Q32 -2 48 -2Q64 -2 48 22", WHITE, 3) +
      shape(
        "M26 32L36 20L60 20L70 32L70 90Q70 94 66 94L30 94Q26 94 26 90Z",
        "#d63a3a",
        flat(STAR4(33, 86, 5), GOLD) +
          flat(STAR4(63, 86, 5), GOLD) +
          flat(STAR4(33, 44, 5), GOLD) +
          flat(STAR4(63, 44, 5), GOLD) +
          shadeRight(60, 0.16)
      ) +
      shape(R(39, 40, 18, 44, 2.5), CREAM, "", 2.5) +
      shape(STAR4(48, 54, 8), GOLD, "", 2) +
      shape(C(48, 72, 4), RED, "", 2) +
      shape("M48 26Q36 16 33 26Q36 36 48 26Z", WHITE, "", 2.5) +
      shape("M48 26Q60 16 63 26Q60 36 48 26Z", WHITE, "", 2.5) +
      shape(C(48, 26, 4), GOLD, "", 2.5)
  );

const cracker = (cx: number, cy: number, deg: number) =>
  tilt(
    deg,
    shape(
      R(cx - 8.5, cy - 16, 17, 32, 3.5),
      RED,
      flat(R(cx - 10, cy - 17, 20, 7), GOLD) + flat(R(cx - 10, cy + 10, 20, 7), GOLD) + shine(R(cx - 5.5, cy - 8, 3.5, 16, 1.7), 0.5) + shadeRight(cx + 3, 0.18)
    ),
    cx,
    cy
  );
const firecracker = () =>
  cord("M48 2V70", "#c9a15a", 3) +
  cracker(27, 28, -38) +
  cracker(69, 28, 38) +
  cracker(27, 60, -38) +
  cracker(69, 60, 38) +
  shape(BURST(48, 80, 15, 7, 7), "#ff8a2a", "", 2.5) +
  flat(BURST(48, 80, 8, 4, 7), "#ffe680");

const oxcharm = () =>
  shape("M24 34Q2 30 6 4Q16 22 32 24Z", CREAM, shade("M6 4Q16 22 32 24L28 30Q12 26 6 4Z", 0.18)) +
  shape("M72 34Q94 30 90 4Q80 22 64 24Z", CREAM, shade("M90 4Q88 26 72 34L66 28Q82 24 90 4Z", 0.18)) +
  shape("M22 40Q4 38 4 50Q16 56 26 48Z", WOOD_DARK) +
  shape("M74 40Q92 38 92 50Q80 56 70 48Z", WOOD_DARK) +
  shape(
    "M24 30Q48 18 72 30Q80 50 70 66Q68 90 48 92Q28 90 26 66Q16 50 24 30Z",
    "#a8652e",
    shadeRight(58, 0.16) + flat("M40 22Q48 40 44 56L52 56Q48 40 56 22Z", "#f3e2bf")
  ) +
  cord("M28 30Q48 20 68 30", RED, 4) +
  shape(E(48, 74, 20, 15), "#f2c9a0") +
  dot(41, 72, 2.8, INK) +
  dot(55, 72, 2.8, INK) +
  cord("M41 82Q48 96 55 82", GOLD, 3) +
  dot(35, 48, 4, INK) +
  dot(61, 48, 4, INK) +
  dot(36.2, 46.6, 1.4, WHITE) +
  dot(62.2, 46.6, 1.4, WHITE);

const frostfan = () => {
  const px = 48;
  const py = 88;
  const at = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return `${n(px + Math.sin(a) * r)} ${n(py - Math.cos(a) * r)}`;
  };
  const ribs = [-52, -26, 0, 26, 52];
  return (
    ribs.map((a) => cord(`M${px} ${py}L${at(a, 40)}`, "#4a3d58", 3.5)).join("") +
    shape(
      `M${at(-54, 66)}A66 66 0 0 1 ${at(54, 66)}L${at(54, 26)}A26 26 0 0 0 ${at(-54, 26)}Z`,
      "#4aa8ee",
      `<path d="M${at(-54, 60)}A60 60 0 0 1 ${at(54, 60)}" fill="none" stroke="#d8f3ff" stroke-width="6"/>` +
        ribs.map((a) => mark(`M${at(a, 26)}L${at(a, 66)}`, 1.6, "#2a78c0")).join("") +
        shade(`M${px} ${py}L${at(20, 80)}L${at(70, 90)}Z`, 0.14)
    ) +
    [0, 60, 120]
      .map((a) => {
        const r = (a * Math.PI) / 180;
        const dx = n(Math.sin(r) * 13);
        const dy = n(Math.cos(r) * 13);
        return cord(`M${48 - dx} ${46 + dy}L${48 + dx} ${46 - dy}`, WHITE, 3);
      })
      .join("") +
    dot(48, 46, 3, WHITE) +
    shape(C(px, py, 5), GOLD)
  );
};

const hexdoll = () =>
  cord("M16 46H80", "#d9b04a", 9) +
  cord("M46 62L30 92", "#d9b04a", 9) +
  cord("M50 62L66 92", "#d9b04a", 9) +
  shape(R(36, 32, 24, 36, 9), "#d9b04a", mark("M42 34V68M48 34V68M54 34V68", 1.6, "#a8842a") + shadeRight(54, 0.16)) +
  shape(C(48, 20, 15), "#e6c25e", mark("M40 8V32M48 6V34M56 8V32", 1.6, "#a8842a") + shadeRound(48, 20, 15, 0.16)) +
  mark("M39 16l6 6M45 16l-6 6M51 16l6 6M57 16l-6 6", 2.6) +
  cord("M37 36H59", RED, 3) +
  cord("M37 58H59", RED, 3) +
  mark("M22 41V51M74 41V51", 3, RED_DEEP) +
  mark("M31 82l8 4M65 82l-8 4", 3, RED_DEEP) +
  cord("M74 24L52 48", STEEL, 3) +
  shape(C(76, 22, 5.5), PURPLE) +
  sparkle(16, 22, 8, "#d9a8ff");

/* ------------------------------------------------------------------ actions */

const strike = () =>
  shape(BURST(48, 48, 47, 30, 10, 0.2), "#ffd23e") +
  flat(BURST(48, 48, 34, 22, 10, 0.2), "#ff8a2a") +
  shape(R(30, 72, 36, 22, 4), RED, mark("M31 80h34M31 87h34", 2, RED_DEEP) + shadeRight(54, 0.18)) +
  [R(19, 28, 15, 32, 7.5), R(33.5, 23, 15, 34, 7.5), R(48, 23, 15, 34, 7.5), R(62.5, 28, 15, 32, 7.5)]
    .map((d) => shape(d, SKIN, shine(R(0, 24, 96, 8), 0.3)))
    .join("") +
  shape(R(19, 44, 58.5, 32, 11), SKIN, shadeRight(58, 0.14) + shade(R(0, 68, 96, 12), 0.14)) +
  shape("M16 56Q14 46 26 46L60 50Q70 52 68 61Q66 68 56 67L24 66Q16 64 16 56Z", "#f7c592", shine(R(24, 50, 22, 3.5, 1.7), 0.5));

const guard = () =>
  mark("M20 28L6 20M16 44L0 44M22 60L8 68", 7) +
  mark("M20 28L6 20M16 44L0 44M22 60L8 68", 3, "#9fd0ff") +
  tilt(
    18,
    shape(R(40, 40, 26, 58, 10), SKIN, shadeRight(56, 0.16)) +
      shape(
        R(36, 52, 34, 30, 5),
        BLUE,
        flat(R(30, 52, 46, 6), GOLD) + flat(R(30, 76, 46, 6), GOLD) + shadeRight(58, 0.2) + shine(R(40, 60, 4, 14, 2), 0.5)
      ) +
      shape(R(33, 8, 40, 36, 12), SKIN, mark("M43 10V26M53 9V26M63 10V26", 2.2) + shadeRight(60, 0.14)) +
      shape("M32 30Q28 42 40 44L58 44Q66 42 63 35L38 32Z", "#f7c592")
  ) +
  sparkle(14, 44, 9, WHITE);

const HEART = "M48 88C18 64 5 47 5 30C5 16 16 7 28 7C37 7 44 12 48 20C52 12 59 7 68 7C80 7 91 16 91 30C91 47 78 64 48 88Z";
const mendAction = () =>
  shape(
    HEART,
    RED,
    shadeRound(48, 44, 46, 0.2) +
      shine(E(27, 25, 9, 6), 0.55) +
      tilt(
        -22,
        flat(R(-20, 38, 140, 22), CREAM) +
          flat(R(36, 38, 24, 22), "#f3dcae") +
          mark("M-20 38h140M-20 60h140", 2.5) +
          mark("M36 38v22M60 38v22", 2) +
          [16, 26, 70, 80].map((x) => dot(x, 45, 1.6, "#b8a27a") + dot(x, 53, 1.6, "#b8a27a")).join("")
      )
  ) +
  sparkle(84, 78, 8, WHITE);

const CLOVER_LEAF = "M0 0C-10 -6 -15 -16 -9 -22C-5 -26 0 -24 0 -19C0 -24 5 -26 9 -22C15 -16 10 -6 0 0Z";
const gamble = () =>
  tilt(
    -10,
    shape(
      R(8, 6, 62, 62, 13),
      "#fff6dc",
      shade("M52 0H100V100H0V54H52Z", 0.12) +
        [
          [24, 22],
          [54, 22],
          [24, 37],
          [54, 37],
          [24, 52],
          [54, 52],
        ]
          .map(([x, y]) => dot(x, y, 5.2, LEAF_DARK))
          .join("")
    ),
    39,
    37
  ) +
  cord("M66 68Q70 84 62 94", LEAF_DARK, 3.5) +
  [0, 90, 180, 270]
    .map(
      (a) =>
        `<g transform="translate(66 66) rotate(${a + 45})">` +
        shape(CLOVER_LEAF, a % 180 === 0 ? LEAF : "#2fb765", shine("M-7 -19a3 4 0 1 0 0.1 0Z", 0.5), 3) +
        `</g>`
    )
    .join("") +
  dot(66, 66, 2.6, LEAF_DARK) +
  sparkle(84, 16, 9);

const mystery = () =>
  shape("M48 40Q28 8 14 22Q22 40 48 40Z", "#5a6aa8") +
  shape("M48 40Q68 8 82 22Q74 40 48 40Z", "#44528a") +
  shape(
    "M16 46Q16 38 24 38L72 38Q80 38 80 46L86 80Q86 92 74 92L22 92Q10 92 10 80Z",
    "#4b5a8f",
    [
      [26, 54],
      [48, 60],
      [70, 54],
      [36, 76],
      [60, 78],
    ]
      .map(([x, y]) => flat(STAR4(x, y, 5), CREAM, 0.85))
      .join("") + shadeRight(62, 0.18)
  ) +
  shape(C(48, 38, 8), "#5a6aa8");

/* ----------------------------------------------------------------- registry */

const ITEM_DRAWINGS: Record<string, () => string> = {
  club, dagger, sword, axe, spear, katana, hammer, sickle, naginata, tanto, kanabo, bow, crossbow, kunai,
  viperfang, frostblade, whip, leechblade,
  buckler, ironshield, strawhat, towershield, spikeshield, umbrella, gauntlets, doorplank,
  oakshield, helmet, armor, ricesack, greatshield, templebell, crate,
  bambooguard, warfan, turtleshell,
  bandages, salve, riceball, greentea, sake, herbs, dango, misosoup,
  peach, noodles, medbox, gingertea, ginseng, sweetpotato, honeypot,
  plumwine, onsenegg, lotustea,
  focusherb, whetstone, luckydie, smokebomb, mirrorcharm, poisonvial, secondwind, warhorn,
  ironvow, luckycharm, firecracker, oxcharm, frostfan, hexdoll,
};
const ACTION_DRAWINGS: Record<ActionArtId, () => string> = { strike, guard, mend: mendAction, gamble };

/** Every item id that has its own picture (v16's catalog, v17's two bows, v19.2's guards and heals, v20's perk cards). */
export const ITEM_ART_IDS: readonly string[] = Object.keys(ITEM_DRAWINGS);
export const ACTION_ART_IDS: readonly ActionArtId[] = ["strike", "guard", "mend", "gamble"];

const cache = new Map<string, string>();
function cached(key: string, draw: () => string): string {
  let svg = cache.get(key);
  if (svg === undefined) {
    svg = build(key, draw);
    cache.set(key, svg);
  }
  return svg;
}

/** The picture for an item. An id nobody drew gets the mystery parcel, never a throw. */
/** v20: the four base cards are card ids too, and wear their action art. */
const BASE_ART: Record<string, ActionArtId> = {
  "base-attack": "strike",
  "base-defend": "guard",
  "base-heal": "mend",
  "base-luck": "gamble",
};

export function itemArtSvg(id: string): string {
  if (Object.prototype.hasOwnProperty.call(BASE_ART, id)) return actionArtSvg(BASE_ART[id]);
  const draw = Object.prototype.hasOwnProperty.call(ITEM_DRAWINGS, id) ? ITEM_DRAWINGS[id] : null;
  return draw ? cached(`i-${id}`, draw) : cached("mystery", mystery);
}

export function actionArtSvg(id: ActionArtId): string {
  const draw = Object.prototype.hasOwnProperty.call(ACTION_DRAWINGS, id) ? ACTION_DRAWINGS[id] : null;
  return draw ? cached(`a-${id}`, draw) : cached("mystery", mystery);
}

/** For `<img src>` and for rasterising into a canvas texture. */
export function artDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
