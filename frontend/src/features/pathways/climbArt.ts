// Pixel art for The Climb, drawn in code. Every sprite is a small grid of characters, one
// character per art pixel, mapped through PALETTE and turned into SVG rects. Nothing here is
// smooth: no curves, no gradients, no strokes. A dark one-pixel outline is added around each
// sprite by `outlined`, as in the John Business art.

/** The colours, by the letter that stands for them in a sprite. */
export const PALETTE: Readonly<Record<string, string>> = {
  O: "#14213D", // ink: outlines, eyes, tent door
  G: "#0B1020", // John's shades
  W: "#FFFFFF",
  B: "#B0302A", // red: beanie, milestone flags
  b: "#8A211D", // red in shadow
  F: "#F3E9D2", // cream fur
  f: "#D8C7A3", // cream in shadow
  H: "#F2C230", // gold: John's hair, the summit flag, sparkles
  h: "#C9952A", // gold in shadow
  S: "#F0B48C", // skin
  s: "#CF8B66", // skin in shadow
  P: "#1F8A8A", // John's parka
  p: "#166969", // parka in shadow
  K: "#7A4E2D", // backpack
  k: "#5A3A22", // dark brown: boots, trunks, straps
  N: "#2B3F6B", // navy trousers
  R: "#B9C3D6", // steel: axe, poles
  r: "#8FA6C9", // steel in shadow, lowered flags
  C: "#1F5FA8", // blue: check-in flags, the climber's cap
  c: "#174A85", // blue in shadow
  Y: "#F2C230", // the climber's jacket
  y: "#C9952A",
  M: "#D9772B", // tent canvas, the climber's pack
  m: "#A85518", // canvas in shadow
  A: "#2E7D4F", // pine, lit side
  D: "#1F5B3A", // pine, shadow side
  E: "#E9EEF6", // snow, smoke
  e: "#C3CEE2", // snow in shadow
  L: "#E9DDBF", // trail dirt, sign boards
  l: "#B89B6A", // trail edge
  V: "#F4F7FB", // cloud
  v: "#CDEBFC", // cloud underside
};

export const INK = PALETTE.O;
export type Art = readonly string[];
export type Run = { x: number; y: number; w: number; fill: string };

/** The same sprite with a one-pixel ink outline around it. It grows by one pixel on every side. */
export function outlined(art: Art): string[] {
  const width = Math.max(...art.map((row) => row.length));
  const at = (x: number, y: number): string => (y >= 0 && y < art.length && x >= 0 && x < art[y].length ? art[y][x] : ".");
  const rows: string[] = [];
  for (let y = -1; y <= art.length; y++) {
    let row = "";
    for (let x = -1; x <= width; x++) {
      const here = at(x, y);
      if (here !== ".") row += here;
      else row += at(x - 1, y) !== "." || at(x + 1, y) !== "." || at(x, y - 1) !== "." || at(x, y + 1) !== "." ? "O" : ".";
    }
    rows.push(row);
  }
  return rows;
}

/** A sprite as runs of one colour, row by row: one rect each. */
export function runs(art: Art): Run[] {
  const out: Run[] = [];
  art.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === key) end++;
      const fill = PALETTE[key];
      if (fill) out.push({ x, y, w: end - x, fill });
      x = end;
    }
  });
  return out;
}

export type Sprite = {
  /** One grid per animation frame, outline included. */
  frames: string[][];
  width: number;
  height: number;
  /** The pixel that stands on the trail: the middle of the feet, or the foot of a pole. */
  foot: { x: number; y: number };
};

function sprite(frames: Art[], foot: { x: number; y: number }, outline = true): Sprite {
  const drawn = frames.map((frame) => (outline ? outlined(frame) : [...frame]));
  const pad = outline ? 1 : 0;
  return { frames: drawn, width: Math.max(...drawn[0].map((row) => row.length)), height: drawn[0].length, foot: { x: foot.x + pad, y: foot.y + pad } };
}

// ---- Sherpa John: red beanie with a cream cuff, blond hair, black wraparound shades, the grin,
// a teal parka with a fur collar, a pack, and an ice axe in his front hand. He faces right.
const JOHN_A: Art = [
  ".....BBBBBB.........",
  "...BBBBBBBBBB.......",
  "..BBBBBBBBBBbb......",
  "..FFFFFFFFFFFf......",
  "..FFFFFFFFFFFf......",
  ".HHHHHHHHSSSS.......",
  ".HHHHHSSSSSSS.......",
  ".HhGGGGGGGGGGG......",
  ".HSGGWGGGGWGGG......",
  "..SSSSSSSSSSs.......",
  "..SSWWWWWWWSs.......",
  "..sSSWWWWWSs........",
  "...ssSSSSss...RRRRRR",
  "..FFFFFFFFFFf...R..R",
  ".FFFFFFFFFFFFf..R...",
  "KKPPPPPPpPPPPPppR...",
  "KKPPPPPPpPPPPPSSR...",
  "KKPPPPPPpPPPpp..R...",
  "KKPPPPPPpPPPpp..R...",
  "kKPPPPPPpPPPpp..R...",
  ".kPPPPPPpPPPpp..R...",
  "...NNNNN.NNNN...R...",
  "...NNNNN.NNNN...R...",
  "...NNNN...NNN...R...",
  "..kkkkk..kkkkk......",
];
// The second idle frame: the axe lifts one pixel and the glint slides across the shades.
const JOHN_B: Art = [
  ".....BBBBBB.........",
  "...BBBBBBBBBB.......",
  "..BBBBBBBBBBbb......",
  "..FFFFFFFFFFFf......",
  "..FFFFFFFFFFFf......",
  ".HHHHHHHHSSSS.......",
  ".HHHHHSSSSSSS.......",
  ".HhGGGGGGGGGGG......",
  ".HSGGGWGGGGWGG......",
  "..SSSSSSSSSSs.......",
  "..SSWWWWWWWSs.......",
  "..sSSWWWWWSs..RRRRRR",
  "...ssSSSSss.....R..R",
  "..FFFFFFFFFFf...R...",
  ".FFFFFFFFFFFFfppR...",
  "KKPPPPPPpPPPPPSSR...",
  "KKPPPPPPpPPPPP..R...",
  "KKPPPPPPpPPPpp..R...",
  "KKPPPPPPpPPPpp..R...",
  "kKPPPPPPpPPPpp..R...",
  ".kPPPPPPpPPPpp..R...",
  "...NNNNN.NNNN...R...",
  "...NNNNN.NNNN...R...",
  "...NNNN...NNN.......",
  "..kkkkk..kkkkk......",
];
export const SHERPA_JOHN = sprite([JOHN_A, JOHN_B], { x: 7, y: 24 });

// ---- The climber: the student, in a blue cap and a gold jacket, with an orange pack. Faces right.
const CLIMBER_TOP: Art = [
  "....CCCCCC....",
  "...CCCCCCCC...",
  "...CCCCCCCCcc.",
  "...kkSSSSSS...",
  "...kSSSSOSS...",
  "...kSSSSSSS...",
  "....sSSSSs....",
  ".MMYYYYYYYy...",
  "MMMYYYYYYYyy..",
  "MMMYYYYYYYyySS",
  "MMmYYYYYYYyy..",
  ".mmYYYYYYYy...",
];
const CLIMBER_A: Art = [...CLIMBER_TOP,
  "...NNNNNNN....",
  "...NNN.NNN....",
  "...NNN.NNN....",
  "..kkkk.kkkk...",
];
const CLIMBER_B: Art = [...CLIMBER_TOP,
  "...NNNNNNN....",
  "..NNNN.NNNN...",
  ".NNN.....NNN..",
  ".kkk.....kkkk.",
];
export const CLIMBER = sprite([CLIMBER_A, CLIMBER_B], { x: 6, y: 15 });

// ---- A camp: an A-frame tent with its door open, a pennant on the ridge pole.
function tent(pennant: string, wave: boolean): Art {
  const p = pennant;
  return [
    wave ? `..........R${p}${p}${p}........` : `..........R${p}${p}${p}${p}.......`,
    wave ? `..........R${p}${p}${p}${p}.......` : `..........R${p}${p}${p}........`,
    "..........R...........",
    "..........MM..........",
    ".........MMmm.........",
    "........MMMmmm........",
    ".......MMMMmmmm.......",
    "......MMMMMmmmmm......",
    ".....MMMMMOOmmmmm.....",
    "....MMMMMOOOOmmmmm....",
    "...MMMMMMOOOOmmmmmm...",
    "..MMMMMMOOOOOOmmmmmm..",
    ".MMMMMMMOOOOOOmmmmmmm.",
    "MMMMMMMMOOOOOOmmmmmmmm",
  ];
}
export const CAMP_LATER = sprite([tent("B", false), tent("B", true)], { x: 11, y: 13 });
export const CAMP_DONE = sprite([tent("H", false), tent("H", true)], { x: 11, y: 13 });

/** Smoke from a camp that has been reached: two puffs that swap places. */
export const SMOKE = sprite([
  ["..EE.", "..EE.", ".....", "EE...", "EE...", ".....", "..E.."],
  [".EE..", ".EE..", ".....", "..EE.", "..EE.", ".....", ".E..."],
], { x: 2, y: 7 }, false);

/** A small campfire beside a reached camp. */
export const FIRE = sprite([
  ["..H..", ".HBH.", ".BBB.", "kkkkk"],
  [".H...", ".BH..", ".BBH.", "kkkkk"],
], { x: 2, y: 3 });

// ---- Flags: a swallow-tailed pennant on a steel pole. `X` is the cloth, `x` its shadow.
function flag(cloth: string, shade: string, mark: "none" | "tick", lowered = false): Art[] {
  const paint = (rows: string[]): string[] => rows.map((row) => row.replace(/X/g, cloth).replace(/x/g, shade));
  const a = mark === "tick"
    ? ["RXXXXXWXX", "RXXXXWXX.", "RWXXWXX..", "RXWWXXXX.", "Rxxxxxxxx"]
    : ["RXXXXXXXX", "RXXXXXXX.", "RXXXXXX..", "RXXXXXXX.", "Rxxxxxxxx"];
  const b = mark === "tick"
    ? ["RXXXXX...", "RXXXXXWXX", "RXXXXWXX.", "RWXXWXX..", "RxWWxxXX.", "R.....xxx"]
    : ["RXXXXX...", "RXXXXXXXX", "RXXXXXXX.", "RXXXXXX..", "RxxxxxXX.", "R.....xxx"];
  const pole = (count: number): string[] => Array.from({ length: count }, () => "R........");
  const top = ["H........"];
  if (lowered) return [[...top, ...pole(6), ...paint(a), ...pole(4)], [...top, ...pole(6), ...paint(a), ...pole(4)]];
  return [[...top, ...paint(a), ...pole(10)], [...top, ...paint(b), ...pole(9)]];
}
const FLAG_FOOT = { x: 0, y: 15 };
export const FLAG_STEP = sprite(flag("B", "b", "none"), FLAG_FOOT);
export const FLAG_STEP_DONE = sprite(flag("B", "b", "tick"), FLAG_FOOT);
export const FLAG_CHECKIN = sprite(flag("C", "c", "none"), FLAG_FOOT);
export const FLAG_CHECKIN_DONE = sprite(flag("C", "c", "tick"), FLAG_FOOT);
export const FLAG_SKIPPED = sprite(flag("r", "r", "none", true), FLAG_FOOT);

// ---- The summit flag: taller, gold, with a red star.
const SUMMIT_A: Art = [
  "H...............",
  "RHHHHHHHHHHHHHHH",
  "RHHHHHBHHHHHHHH.",
  "RHHHHBBBHHHHHH..",
  "RHHHBBBBBHHHH...",
  "RHHHHBBBHHHHHH..",
  "RHHHHBHBHHHHHHH.",
  "Rhhhhhhhhhhhhhhh",
  ...Array.from({ length: 16 }, () => "R..............."),
];
const SUMMIT_B: Art = [
  "H...............",
  "RHHHHHHHH.......",
  "RHHHHHBHHHHHHHHH",
  "RHHHHBBBHHHHHHH.",
  "RHHHBBBBBHHHHH..",
  "RHHHHBBBHHHHH...",
  "RHHHHBHBHHHHHH..",
  "RhhhhhhhhHHHHHH.",
  "R........hhhhhhh",
  ...Array.from({ length: 15 }, () => "R..............."),
];
export const SUMMIT_FLAG = sprite([SUMMIT_A, SUMMIT_B], { x: 0, y: 23 });

/** A sparkle by the summit flag: a plus that turns into a dot. */
export const SPARKLE = sprite([
  [".W.", "WHW", ".W."],
  ["...", ".W.", "..."],
], { x: 1, y: 1 }, false);

/** The arrow that bobs over whatever comes next. */
export const NEXT_ARROW = sprite([[
  ".HHH.",
  ".HHH.",
  "HHHHH",
  ".HHH.",
  "..H..",
]], { x: 2, y: 4 });

/** The cue over Sherpa John's head: he has a tip. */
export const TIP_CUE = sprite([[
  "WWWWWWW",
  "WWWOWWW",
  "WWWOWWW",
  "WWWWWWW",
  "WWWOWWW",
  "WWWWWWW",
  "..WW...",
  "..W....",
]], { x: 2, y: 7 });

// ---- Pines, in two sizes.
export const PINE_SMALL = sprite([[
  "...AD...",
  "..AADD..",
  ".AAADDD.",
  "..AADD..",
  ".AAADDD.",
  "AAAADDDD",
  ".AAADDD.",
  "AAAADDDD",
  "...kk...",
  "...kk...",
]], { x: 3, y: 9 });
export const PINE_LARGE = sprite([[
  ".....AD.....",
  "....AADD....",
  "...AAADDD...",
  "..AAAADDDD..",
  "...AAADDD...",
  "..AAAADDDD..",
  ".AAAAADDDDD.",
  "..AAAADDDD..",
  ".AAAAADDDDD.",
  "AAAAAADDDDDD",
  ".AAAAADDDDD.",
  "AAAAAADDDDDD",
  ".....kk.....",
  ".....kk.....",
  ".....kk.....",
]], { x: 5, y: 14 });

// ---- Clouds: blocks of white with a pale underside. No outline, so they stay in the distance.
export const CLOUD_A = sprite([[
  "......VVVVVV..........",
  "...VVVVVVVVVVV..VVV...",
  "..VVVVVVVVVVVVVVVVVVV.",
  "VVVVVVVVVVVVVVVVVVVVVV",
  ".vvvvvvvvvvvvvvvvvvvv.",
]], { x: 0, y: 4 }, false);
export const CLOUD_B = sprite([[
  "....VVVV......",
  "..VVVVVVVVVV..",
  "VVVVVVVVVVVVVV",
  ".vvvvvvvvvvvv.",
]], { x: 0, y: 3 }, false);

// ---- A three-by-five pixel alphabet for the signs on the mountain.
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  N: ["X..X", "XX.X", "X.XX", "X..X", "X..X"],
  E: ["XXX", "X..", "XX.", "X..", "XXX"],
  W: ["X...X", "X...X", "X.X.X", "XX.XX", "X...X"],
  T: ["XXX", ".X.", ".X.", ".X.", ".X."],
  R: ["XX.", "X.X", "XX.", "X.X", "X.X"],
  M: ["X...X", "XX.XX", "X.X.X", "X...X", "X...X"],
};

/** A sign board on a post: cream with ink letters, one row of text per line. Letters not in the alphabet are left out. */
export function signBoard(lines: readonly string[]): Sprite {
  const drawn = lines.map((text) => {
    const letters = [...text.toUpperCase()].map((letter) => GLYPHS[letter]).filter((glyph): glyph is readonly string[] => Boolean(glyph));
    return Array.from({ length: 5 }, (_, row) => letters.map((glyph) => glyph[row].replace(/X/g, "O").replace(/\./g, "L")).join("L"));
  });
  const inner = Math.max(...drawn.map((rows) => rows[0].length));
  const width = inner + 2;
  const blank = "L".repeat(width);
  const centred = (row: string): string => { const spare = inner - row.length; return `L${"L".repeat(Math.floor(spare / 2))}${row}${"L".repeat(spare - Math.floor(spare / 2))}L`; };
  const board = drawn.flatMap((rows) => [blank, ...rows.map(centred)]);
  const post = Array.from({ length: 3 }, () => `${".".repeat(Math.floor(width / 2) - 1)}kk`);
  const art = [...board, blank, ...post];
  return sprite([art], { x: Math.floor(width / 2), y: art.length - 1 });
}

export const NEW_TERM_SIGN = signBoard(["NEW", "TERM"]);
