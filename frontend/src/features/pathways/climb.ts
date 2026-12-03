// The Climb: one trail up one mountain. Everything here is plain data, so it can be tested
// without drawing anything: which markers sit on the trail, in what order and state, where the
// climber stands, and where each marker goes on the drawing.
import type { LifeStage, Milestone, MilestoneKind, Stage, Trail } from "./contract";
import { creditProgress, formatYears, MILESTONE_KINDS, STAGE_KINDS } from "./model";
import type { SavedCheckin } from "./storage";
import tipData from "./tips.v1.json";

/** What kind of step a marker is, which is also what a tip is about. */
export type ClimbKind = MilestoneKind | "work" | "checkin";
/** "skipped" is a step the student said does not apply to them: passed, but not done. */
export type MarkerState = "done" | "skipped" | "next" | "later";
const isPassed = (state: MarkerState): boolean => state === "done" || state === "skipped";
export type MarkerType = "camp" | "milestone" | "checkin" | "checkpoint";

export type ClimbMarker = {
  id: string;
  type: MarkerType;
  /** The full name, for the detail panel and the button's accessible name. */
  label: string;
  /** A word or two drawn beside the marker. Milestone flags carry none. */
  short: string;
  timing: string;
  detail: string | null;
  kind: ClimbKind;
  state: MarkerState;
  /** The milestone a flag stands for, so the panel can tick it. */
  milestoneId: string | null;
};

export type Climb = {
  /** Bottom of the mountain first: every camp and every step, with the check-ins among them. */
  markers: ClimbMarker[];
  /** The marker the climber is walking toward. Equal to markers.length at the summit. */
  climber: number;
  /** The kind of the next step, for choosing a tip. */
  nextKind: ClimbKind;
  /** Every camp and flag on the trail is done (and there is at least one). */
  summit: boolean;
  stepsDone: number;
  /** Steps marked "doesn’t apply to me". They count as passed. */
  stepsSkipped: number;
  stepsTotal: number;
  /** Whole percent of the trail's credits finished, when both numbers are known. */
  creditPercent: number | null;
};

const MAX_PAST_CHECKINS = 2;
const STEPS_PER_CHECKIN = 3;

const CAMP_KIND: Record<Stage["kind"], ClimbKind> = {
  school: "class", training: "class", exam: "exam", application: "application", licence: "licence", work: "work",
};

function yearsText(stage: Stage): string {
  const { low, high } = stage.years;
  if (high <= 0) return stage.paid ? "Paid" : "";
  const span = low === high ? `${high}` : `${low}–${high}`;
  return `About ${span} year${high === 1 && low === high ? "" : "s"}${stage.paid ? ", paid" : ""}`;
}

type Placed = { marker: ClimbMarker; at: number; order: number };

/**
 * The markers on the trail, in climbing order. Camps are the trail's stages, flags are its
 * milestones, and check-ins sit where the climber is: past ones just behind, the next one
 * a few steps ahead.
 */
export function buildClimb(trail: Trail, done: readonly string[], checkins: readonly SavedCheckin[], credits: number | null, skipped: readonly string[] = []): Climb {
  const milestones = trail.milestones;
  const stages = trail.stages;
  const ticked = new Set(done);
  const stepsDone = milestones.filter((item) => ticked.has(item.id)).length;
  const set = new Set(skipped.filter((id) => !ticked.has(id)));
  const stepsSkipped = milestones.filter((item) => set.has(item.id)).length;
  const credit = creditProgress(credits, trail.credits_total, trail.credits_per_term, null);
  const creditPercent = credit ? credit.percent : null;

  // Where each camp and flag sits, as a share of the way up. A camp is half placed by its years
  // and half by its turn in the list, so the gates at the end of school do not pile up at the top.
  const totalYears = stages.reduce((sum, stage) => sum + Math.max(0, stage.years.high), 0);
  let passed = 0;
  const placed: Placed[] = [];
  stages.forEach((stage, index) => {
    passed += Math.max(0, stage.years.high);
    const turn = (index + 1) / stages.length;
    const at = totalYears > 0 ? (passed / totalYears + turn) / 2 : turn;
    placed.push({ at, order: 1, marker: {
      id: `camp-${index}`, type: "camp", label: stage.label, short: STAGE_KINDS[stage.kind], timing: yearsText(stage),
      detail: stage.note, kind: CAMP_KIND[stage.kind], state: "later", milestoneId: null,
    } });
  });
  milestones.forEach((item: Milestone, index) => {
    placed.push({ at: (index + 0.5) / milestones.length, order: 0, marker: {
      id: `step-${item.id}`, type: "milestone", label: item.label, short: "", timing: item.timing, detail: item.detail,
      kind: item.kind, state: ticked.has(item.id) ? "done" : set.has(item.id) ? "skipped" : "later", milestoneId: item.id,
    } });
  });
  // Array.prototype.sort is stable: ties keep stage order and milestone order.
  placed.sort((a, b) => a.at - b.at || a.order - b.order);
  const route = placed.map((item) => item.marker);

  // A camp is reached once every flag below it is ticked. School camps also wait for the credits.
  let flagsBelow = 0;
  let openBelow = false;
  for (const marker of route) {
    if (marker.type === "milestone") { flagsBelow += 1; if (!isPassed(marker.state)) openBelow = true; continue; }
    const schooling = marker.kind === "class";
    const creditsShort = schooling && creditPercent !== null && creditPercent < 100;
    const byFlags = flagsBelow > 0 && !openBelow && !creditsShort;
    const byCredits = schooling && milestones.length === 0 && creditPercent === 100;
    if (byFlags || byCredits) marker.state = "done"; else openBelow = true;
  }

  // Every camp and every step is drawn, so the mountain keeps its shape as steps are ticked.
  const past = checkins.slice(-MAX_PAST_CHECKINS);
  const visible = route;

  // The climber walks toward the first thing not yet done.
  const target = visible.findIndex((marker) => !isPassed(marker.state));
  const at = target === -1 ? visible.length : target;
  if (target !== -1) visible[target].state = "next";
  const summit = target === -1 && visible.length > 0;
  const nextKind: ClimbKind = target === -1 ? "work" : visible[target].kind;

  const behind: ClimbMarker[] = past.map((item, index) => ({
    id: `checkin-${index}`, type: "checkin", label: `${item.term} check-in`, short: item.term.length > 12 ? `${item.term.slice(0, 11)}…` : item.term,
    timing: item.schedule.length ? `${item.schedule.length} class${item.schedule.length === 1 ? "" : "es"} planned` : "No class schedule",
    detail: item.schedule.length ? item.schedule.join(" · ") : null, kind: "checkin", state: "done", milestoneId: null,
  }));
  const markers = [...visible.slice(0, at), ...behind, ...visible.slice(at)];
  const climber = at + behind.length;
  if (!summit && visible.length > 0) {
    // The next check-in comes after the next few open flags: the "three things".
    // With no open flags ahead it is the very next thing.
    let open = 0;
    let slot = climber;
    for (let index = climber; index < markers.length && open < STEPS_PER_CHECKIN; index++) {
      if (markers[index].type === "milestone" && !isPassed(markers[index].state)) { open += 1; slot = index + 1; }
    }
    markers.splice(slot, 0, {
      id: "checkpoint", type: "checkpoint", label: "New term? Add this term’s classes", short: "New term?", timing: "",
      detail: null, kind: "checkin", state: "later", milestoneId: null,
    });
  }
  return { markers, climber, nextKind, summit, stepsDone, stepsSkipped, stepsTotal: milestones.length, creditPercent };
}

/** A marker's name for a screen reader: what it is, what it says, and how far along it is. */
export function markerName(marker: ClimbMarker): string {
  const what = marker.type === "camp" ? `Camp, ${marker.short}` : marker.type === "milestone" ? `Step, ${MILESTONE_KINDS[marker.kind as MilestoneKind].label}`
    : marker.type === "checkin" ? "Past check-in" : "Next checkpoint";
  const state = marker.state === "done" ? "done" : marker.state === "skipped" ? "doesn’t apply to me" : marker.state === "next" ? "next" : "later";
  return marker.type === "checkpoint" ? `${what}: ${marker.label}` : `${what}: ${marker.label}, ${state}`;
}

/** How long the whole route is, in years: what sets how tall the mountain is. */
export function routeYears(trail: Trail): number {
  return Math.max(trail.years_to_start.high, trail.years_to_full_pay?.high ?? 0, trail.stages.reduce((sum, stage) => sum + Math.max(0, stage.years.high), 0));
}

// ---- Where things go on the drawing. Everything is in art pixels: the component draws one
// square per pixel and scales the whole scene. The trail is a set of switchbacks: nearly level
// legs that cross the face, joined at alternate ends by a short steep stair. Step flags stand
// along the legs, never more than two to a leg; camps sit on a ledge at the turns; the summit
// flag stands where the last stair tops out. The legs depend only on the trail's camps and
// steps, so the mountain keeps its shape while steps are ticked. Check-ins take no room of
// their own: past ones are planted at the start of the legs just below the climber, and the
// next one waits on a ledge at a turn a little way ahead.

/** A place on the trail: the top of the dirt, and which way the trail heads there (1 right, -1 left). */
export type Spot = { x: number; y: number; face: 1 | -1 };
/** A level strip of trail, drawn as dirt with its edge underneath. */
export type Tread = { x: number; y: number; w: number; /** A step of a stair, not a level stretch. */ stair?: boolean };
/** One row of the mountain, two art pixels high: its left and right edge and where its shadow side starts. */
export type RockRow = { y: number; left: number; right: number; shade: number };
/** A strip of trail in walking order: where it starts along the trail and on the drawing, and which way it runs. */
export type TrailPiece = { s: number; x: number; y: number; len: number; dir: 1 | -1; /** Part of a leg, not of a stair. */ flat: boolean };

export type ClimbScene = {
  width: number;
  height: number;
  /** The top of the ground the mountain stands on. */
  ground: number;
  /** How many switchback legs the trail has. A longer route has more, on a taller mountain. */
  legs: number;
  /** How many step flags stand on each leg, bottom leg first. */
  flagsPerLeg: number[];
  treads: Tread[];
  /** The ledges beside the turns, where camps are pitched and the next check-in waits. */
  ledges: Tread[];
  /** Where each marker stands, in marker order. */
  places: Spot[];
  /** Where the "NEW TERM" sign stands, beside the next check-in's flag. Null when there is no next check-in. */
  sign: Spot | null;
  /** How far along the trail the climber stands while walking toward marker i. One more entry than markers: the summit. */
  stands: number[];
  /** How far along the trail Sherpa John stands, for each of those. */
  sherpa: number[];
  /** What the climber is walking toward, for each of those: a camp, a step flag, or the summit flag. */
  ahead: Spot[];
  /** The foot of the summit flag. */
  summit: Spot;
  /** The trail's whole length, and its level strips in walking order, for `spotAt`. */
  length: number;
  pieces: TrailPiece[];
  rows: RockRow[];
  /** The middle of the mountain. */
  centre: number;
};

/** Art pixels climbed from one leg to the next: a gentle rise along the leg, then the stair. */
export const LEG_PITCH = 30;
const LEG_STEPS = 3;
const LEG_STEP = 2;
const STAIRS = 6;
const STAIR_RUN = 3;
/** How far a stair step rises. The component draws stair treads this thick, so the stair reads as one band. */
export const STAIR_RISE = 4;
/** The last stair, to the summit, has this many more steps. */
const SUMMIT_STAIRS = 3;
const CAMP_LEDGE = 36;
const SIGN_LEDGE = 42;
const ROCK_MARGIN = 28;
const SKY = 64;
const GROUND = 20;
const MIN_LEGS = 3;
/** Half the width a leg may use, by how many legs it is below the top one. */
const reach = (below: number): number => Math.min(126, 66 + 12 * below);
/** The top two legs are short: one flag each. The wider legs below take two. */
const legRoom = (below: number): number => (below <= 1 ? 1 : 2);
const onTrail = (marker: ClimbMarker): boolean => marker.type === "camp" || marker.type === "milestone";

type LegPlan = { flags: number[]; camp: number | null };

/** Which camps and step flags go on which leg, for a trail of `total` legs; null when they do not fit. */
function planLegs(markers: readonly ClimbMarker[], total: number): LegPlan[] | null {
  const legs: LegPlan[] = [{ flags: [], camp: null }];
  markers.forEach((marker, index) => {
    if (!onTrail(marker)) return;
    let leg = legs[legs.length - 1];
    if (marker.type === "camp") { leg.camp = index; legs.push({ flags: [], camp: null }); return; }
    if (leg.flags.length >= legRoom(total - legs.length)) { leg = { flags: [], camp: null }; legs.push(leg); }
    leg.flags.push(index);
  });
  if (legs.length > total) return null;
  while (legs.length < total) legs.push({ flags: [], camp: null });
  return legs;
}

const hash = (value: number): number => { const x = Math.sin(value * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const even = (value: number): number => Math.round(value / 2) * 2;

/**
 * The whole drawing for these markers: the switchbacks, a place for every marker, where the
 * climber and Sherpa John stand for each step of the way, and the mountain around them. `climber`
 * is the marker being walked toward: it only decides where the check-in flags go. The same
 * markers always give the same scene.
 */
export function buildScene(markers: readonly ClimbMarker[], years = 0, climber = 0): ClimbScene {
  let plan: LegPlan[] | null = null;
  // A longer route is a taller mountain with more switchbacks, even when few steps are drawn on it.
  const least = Math.min(7, MIN_LEGS + Math.floor(Math.max(0, Number.isFinite(years) ? years : 0) / 3));
  for (let total = least; total <= 40 && !plan; total++) plan = planLegs(markers, total);
  const legs = plan ?? [{ flags: [], camp: null }];
  const count = legs.length;
  const height = SKY + count * LEG_PITCH + SUMMIT_STAIRS * STAIR_RISE + GROUND;
  const ground = height - GROUND;
  const widest = reach(count - 1) + ROCK_MARGIN + 14;
  const width = even(Math.max(288, widest * 2 + 56));
  const centre = width / 2;

  const pieces: TrailPiece[] = [];
  const treads: Tread[] = [];
  const places: Spot[] = markers.map(() => ({ x: centre, y: ground, face: 1 }));
  const standFor: number[] = markers.map(() => 0);
  /** Where each leg starts along the trail, and the ledge its stair tops out on. */
  const legStart: number[] = [];
  const turns: Array<{ x: number; y: number; dir: 1 | -1; camp: boolean }> = [];
  let s = 0;
  let x = centre - reach(count - 1) - 14;
  let y = ground - 2;
  const add = (len: number, dir: 1 | -1, flat: boolean): void => {
    pieces.push({ s, x, y, len, dir, flat });
    treads.push(flat ? { x: dir > 0 ? x : x - len, y, w: len } : { x: dir > 0 ? x : x - len, y, w: len, stair: true });
    s += len;
    x += dir * len;
  };
  let summit: Spot = { x: centre, y, face: 1 };
  legs.forEach((leg, index) => {
    const below = count - 1 - index;
    const dir: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const stairFoot = centre + dir * (reach(below) - 54);
    const flat = Math.abs(stairFoot - x);
    const first = index === 0;
    const slots = leg.flags.length >= 2 ? (first ? [0.4, 0.78] : [0.3, 0.72]) : [first ? 0.55 : 0.5];
    const steps = leg.flags.length >= 2 ? [0.14, first ? 0.6 : 0.52, 0.92] : [0.18, 0.78, 0.93];
    const startS = s;
    const startX = x;
    legStart.push(startS);
    let walked = 0;
    for (let step = 0; step <= LEG_STEPS; step++) {
      const until = step === LEG_STEPS ? flat : even(flat * steps[step]);
      add(until - walked, dir, true);
      walked = until;
      if (step < LEG_STEPS) y -= LEG_STEP;
    }
    leg.flags.forEach((marker, slot) => {
      const along = even(flat * slots[slot]);
      const piece = pieces.find((item) => item.flat && item.s <= startS + along && startS + along < item.s + item.len) ?? pieces[pieces.length - 1];
      places[marker] = { x: startX + dir * along, y: piece.y, face: dir };
      // A flag flies to the right of its pole, so a climber coming from the right stops further back.
      standFor[marker] = startS + along - (dir > 0 ? 12 : 21);
    });
    const footS = s;
    const last = index === count - 1;
    for (let step = 0; step < STAIRS + (last ? SUMMIT_STAIRS : 0); step++) { y -= STAIR_RISE; add(STAIR_RUN, dir, false); }
    // The stair tops out at a turn: a camp is pitched on a ledge there, and the last one is the summit.
    if (leg.camp !== null) { places[leg.camp] = { x: x + dir * 16, y, face: dir }; standFor[leg.camp] = footS - 6; }
    if (last) summit = { x: x + dir * 9, y, face: dir };
    else turns.push({ x, y, dir, camp: leg.camp !== null });
  });
  const length = s;
  const summitStand = length - 2;
  const legOf = (at: number): number => Math.max(0, legStart.filter((start) => start <= at).length - 1);

  // Each check-in borrows the stand of the camp or step that follows it, so the climber's place never depends on it.
  const stands: number[] = markers.map(() => summitStand);
  for (let index = markers.length - 1, following = summitStand; index >= 0; index--) {
    if (onTrail(markers[index])) following = standFor[index];
    stands[index] = following;
  }
  stands.push(summitStand);
  const ahead: Spot[] = markers.map(() => summit);
  for (let index = markers.length - 1, following = summit; index >= 0; index--) {
    if (onTrail(markers[index])) following = places[index];
    ahead[index] = following;
  }
  ahead.push(summit);
  const here = stands[Math.min(stands.length - 1, Math.max(0, climber))];
  const climberLeg = legOf(here);

  // Past check-ins: blue flags at the start of the legs just below the climber, or at the trailhead on the first leg.
  const pastFlags = markers.map((marker, index) => (marker.type === "checkin" ? index : -1)).filter((index) => index >= 0);
  pastFlags.forEach((marker, order) => {
    const leg = climberLeg - (pastFlags.length - order);
    const at = leg >= 0 ? legStart[leg] + (leg === 0 ? 20 : 10) : 4 + order * 14;
    places[marker] = spotOn(pieces, at);
  });
  // The next check-in: a flag and a sign on the ledge at the first turn ahead that has no camp.
  const checkpoint = markers.findIndex((marker) => marker.type === "checkpoint");
  let sign: Spot | null = null;
  const signTurn = (() => {
    if (checkpoint === -1) return -1;
    const before = markers.slice(0, checkpoint).map((marker, index) => (onTrail(marker) ? index : -1)).filter((index) => index >= 0).pop();
    const from = before === undefined ? climberLeg : Math.max(climberLeg, legOf(standFor[before] + 22));
    return turns.findIndex((turn, index) => !turn.camp && index >= from);
  })();
  if (checkpoint !== -1) {
    if (signTurn >= 0) {
      const turn = turns[signTurn];
      places[checkpoint] = { x: turn.x + (turn.dir > 0 ? 6 : -38), y: turn.y, face: turn.dir };
      sign = { x: turn.x + (turn.dir > 0 ? 28 : -14), y: turn.y, face: turn.dir };
    } else {
      // Every turn ahead has a camp: the flag stands at the start of the next leg up, without its sign.
      places[checkpoint] = spotOn(pieces, legStart[Math.min(count - 1, climberLeg + 1)] + 10);
    }
  }
  const ledges: Tread[] = turns.map((turn, index) => {
    const w = turn.camp ? CAMP_LEDGE : index === signTurn ? SIGN_LEDGE : 8;
    return { x: turn.dir > 0 ? turn.x : turn.x - w, y: turn.y, w };
  });
  ledges.push({ x: summit.face > 0 ? summit.x - 9 : summit.x - 7, y: summit.y, w: 16 });

  // Sherpa John follows a little way behind the climber, on level trail, clear of the climber and of every marker.
  const sherpa = stands.map((stand) => {
    const at = spotOn(pieces, stand);
    const clear = (where: number): boolean => {
      const piece = pieces.find((item) => item.s <= where && where < item.s + item.len);
      if (!piece || !piece.flat || where < 8) return false;
      const john = spotOn(pieces, where);
      if (Math.abs(john.y - at.y) < 28 && Math.abs(john.x - at.x) < 18) return false;
      if (sign && Math.abs(sign.y - john.y) <= 26 && Math.abs(sign.x - john.x) < 24) return false;
      return markers.every((marker, index) => {
        const place = places[index];
        if (Math.abs(place.y - john.y) > 26) return true;
        if (marker.type === "camp") return Math.abs(place.x - john.x) > 24;
        return john.x + 11 < place.x - 2 || john.x - 11 > place.x + 11;
      });
    };
    for (let back = 18; back <= 120; back += 2) if (clear(stand - back)) return stand - back;
    for (let ahead = 18; ahead <= 60; ahead += 2) if (clear(stand + ahead)) return stand + ahead;
    return Math.max(0, stand - 18);
  });

  // The mountain: wide enough at every leg for the trail, its camps and a margin of rock, rising to the summit ledge.
  const levels: Array<{ y: number; left: number; right: number }> = [];
  const top = summit.y;
  levels.push({ y: top, left: summit.x - 9, right: summit.x + 9 });
  for (let index = count - 1; index >= 0; index--) {
    const half = reach(count - 1 - index) + ROCK_MARGIN;
    levels.push({ y: ground - 2 - index * LEG_PITCH, left: centre - half, right: centre + half });
  }
  levels.push({ y: ground, left: centre - widest, right: centre + widest });
  const rows: RockRow[] = [];
  for (let rowY = top; rowY < ground; rowY += 2) {
    const upper = [...levels].reverse().find((level) => level.y <= rowY) ?? levels[0];
    const lower = levels.find((level) => level.y > rowY) ?? levels[levels.length - 1];
    const share = lower.y === upper.y ? 0 : (rowY - upper.y) / (lower.y - upper.y);
    const row = (rowY - top) / 2;
    // Crags: each row steps in or out a little, the same way every time.
    const jag = (seed: number): number => (rowY - top < 4 ? 0 : [0, 0, 2, 0, -2, 0, 2, 4][Math.floor(hash(row * 3 + seed) * 8)]);
    const left = even(upper.left + (lower.left - upper.left) * share) - jag(1);
    const right = even(upper.right + (lower.right - upper.right) * share) + jag(2);
    const shade = even(summit.x + 12 + (rowY - top) * 0.3) + [0, 2, 0, 4, 2, 6][row % 6];
    rows.push({ y: rowY, left, right, shade: Math.min(right, Math.max(left, shade)) });
  }
  return { width, height, ground, legs: count, flagsPerLeg: legs.map((leg) => leg.flags.length), treads, ledges, places, sign, stands, sherpa, ahead, summit, length, pieces, rows, centre };
}

function spotOn(pieces: readonly TrailPiece[], at: number): Spot {
  const last = pieces[pieces.length - 1];
  if (!last) return { x: 0, y: 0, face: 1 };
  const clamped = Math.min(last.s + last.len - 1, Math.max(0, at));
  const piece = pieces.find((item) => item.s <= clamped && clamped < item.s + item.len) ?? last;
  return { x: piece.x + piece.dir * (clamped - piece.s), y: piece.y, face: piece.dir };
}

/** The place `at` art pixels along the trail from its start. Past either end it stays at that end. */
export function spotAt(scene: ClimbScene, at: number): Spot {
  return spotOn(scene.pieces, at);
}

/** How much sky the idle view tries to keep beside the mountain, and how far from its edge the climber's party stays. */
const SKY_BESIDE = 30;
const FRAME_MARGIN = 16;

export type ClimbWindow = { x: number; y: number; width: number; height: number };

/** The whole mountain. */
export function wholeWindow(scene: ClimbScene): ClimbWindow {
  return { x: 0, y: 0, width: scene.width, height: scene.height };
}

/**
 * The idle view: a window of a fixed size on the student's own switchback. It holds the climber,
 * Sherpa John and whatever comes next, with the climber low in the frame so the mountain rises
 * behind. It never looks past the edge of the drawing.
 */
export function idleWindow(scene: ClimbScene, climber: number, size: { width: number; height: number }): ClimbWindow {
  const index = Math.min(scene.stands.length - 1, Math.max(0, climber));
  const here = spotAt(scene, scene.stands[index]);
  const john = spotAt(scene, scene.sherpa[index]);
  const next = scene.ahead[index];
  const xs = [here.x, john.x, next.x];
  const width = Math.min(scene.width, size.width);
  const height = Math.min(scene.height, size.height);
  // Keep the three in frame, and pull the frame toward the nearer edge of the mountain so the sky shows beside it.
  const row = scene.rows.find((item) => item.y >= here.y - 16) ?? scene.rows[scene.rows.length - 1];
  const edge = row && here.x - row.left > row.right - here.x ? row.right + SKY_BESIDE - width : row ? row.left - SKY_BESIDE : here.x - width / 2;
  const least = Math.max(...xs) + FRAME_MARGIN - width;
  const most = Math.min(...xs) - FRAME_MARGIN;
  const wanted = least <= most ? Math.min(most, Math.max(least, edge)) : (Math.min(...xs) + Math.max(...xs)) / 2 - width / 2;
  const x = Math.round(Math.min(scene.width - width, Math.max(0, wanted)));
  const y = Math.round(Math.min(scene.height - height, Math.max(0, Math.min(here.y, next.y + 30) - height * 0.66)));
  return { x, y, width, height };
}

// ---- The summit banner.

/** "About 3 years to the summit", from the time this trail has left for this student. */
export function summitText(trail: Trail): string {
  const years = trail.years_to_start;
  if (years.high <= 0) return "The summit is within reach now";
  const span = formatYears(years);
  return span.startsWith("up to") ? `Up to ${span.slice(6)} to the summit` : `About ${span} to the summit`;
}

// ---- Sherpa John's tips.

export type Tip = { id: string; kind: ClimbKind; text: string; stages?: LifeStage[] };
export const TIPS = tipData.tips as Tip[];
export const TIPS_LABEL: string = tipData.label;

/**
 * The tips for the next step, in the order John gives them: those written for this life stage
 * first, then the ones for everyone. A tip written for another stage is left out.
 */
export function tipsFor(kind: ClimbKind, lifeStage: LifeStage | null, tips: readonly Tip[] = TIPS): Tip[] {
  const mine = tips.filter((tip) => tip.kind === kind && (!tip.stages || (lifeStage !== null && tip.stages.includes(lifeStage))));
  const rank = (tip: Tip): number => (tip.stages ? 0 : 1);
  return [...mine].sort((a, b) => rank(a) - rank(b));
}

/** The tip at a turn, going round again after the last one. Null when there are none. */
export function tipAt(tips: readonly Tip[], turn: number): Tip | null {
  return tips.length ? tips[((turn % tips.length) + tips.length) % tips.length] : null;
}
