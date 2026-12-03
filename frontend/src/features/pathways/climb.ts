// The Climb: one trail up one mountain. Everything here is plain data, so it can be tested
// without drawing anything: which markers sit on the trail, in what order and state, where the
// climber stands, and where each marker goes on the drawing.
import type { LifeStage, Milestone, MilestoneKind, Stage, StudyOption, Trail } from "./contract";
import { costFor, creditProgress, formatMoney, formatYears, MILESTONE_KINDS, STAGE_KINDS } from "./model";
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
  /** Bottom of the mountain first. Never more than MAX_MARKERS. */
  markers: ClimbMarker[];
  /** The marker the climber is walking toward. Equal to markers.length at the summit. */
  climber: number;
  /** Milestones further up the trail that are not drawn. */
  laterSteps: number;
  /** Ticked milestones lower down that are not drawn. */
  earlierSteps: number;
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

export const MAX_MARKERS = 12;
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

  // Keep the drawing readable: every camp, the check-ins, and as many flags as fit, starting just behind the next one.
  const past = checkins.slice(-MAX_PAST_CHECKINS);
  const camps = route.filter((marker) => marker.type === "camp").slice(0, MAX_MARKERS - STEPS_PER_CHECKIN - past.length - 1);
  const room = Math.max(0, MAX_MARKERS - camps.length - past.length - 1);
  const flags = route.filter((marker) => marker.type === "milestone");
  const firstOpen = flags.findIndex((marker) => !isPassed(marker.state));
  const start = flags.length <= room ? 0 : Math.max(0, Math.min((firstOpen === -1 ? flags.length : firstOpen) - 1, flags.length - room));
  const shown = new Set<ClimbMarker>([...camps, ...flags.slice(start, start + room)]);
  const visible = route.filter((marker) => shown.has(marker));
  const earlierSteps = start;
  const laterSteps = Math.max(0, flags.length - start - room);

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
  return { markers, climber, laterSteps, earlierSteps, nextKind, summit, stepsDone, stepsSkipped, stepsTotal: milestones.length, creditPercent };
}

/** A marker's name for a screen reader: what it is, what it says, and how far along it is. */
export function markerName(marker: ClimbMarker): string {
  const what = marker.type === "camp" ? `Camp, ${marker.short}` : marker.type === "milestone" ? `Step, ${MILESTONE_KINDS[marker.kind as MilestoneKind].label}`
    : marker.type === "checkin" ? "Past check-in" : "Next checkpoint";
  const state = marker.state === "done" ? "done" : marker.state === "skipped" ? "doesn’t apply to me" : marker.state === "next" ? "next" : "later";
  return marker.type === "checkpoint" ? `${what}: ${marker.label}` : `${what}: ${marker.label}, ${state}`;
}

// ---- Where things go on the drawing. The mountain is 400 wide; how tall depends on the route.

export type ClimbShape = {
  /** The drawing's height. A longer route is a taller mountain. */
  height: number;
  /** The height of the ground line, where the mountain stands. */
  base: number;
  /** The trail, base camp first. It only ever goes up, so each height has one place on it. */
  trail: Array<[number, number]>;
};
export const CLIMB_WIDTH = 400;
const PEAK_Y = 62;
const GROUND = 92;
const TOP_Y = 70;

/** How long the whole route is, in years: what sets the mountain's height. */
export function routeYears(trail: Trail): number {
  return Math.max(trail.years_to_start.high, trail.years_to_full_pay?.high ?? 0, trail.stages.reduce((sum, stage) => sum + Math.max(0, stage.years.high), 0));
}

/** The mountain for a route of this many years: taller for longer routes, with more switchbacks. */
export function climbShape(years: number): ClimbShape {
  const height = Math.round(Math.min(660, Math.max(430, 380 + 32 * (Number.isFinite(years) ? years : 0))));
  const base = height - GROUND;
  const startY = base - 12;
  const legs = Math.max(3, Math.round((startY - TOP_Y) / 88));
  const trail: Array<[number, number]> = [[150, startY]];
  for (let turn = 1; turn < legs; turn++) {
    const y = Math.round(startY - (turn * (startY - TOP_Y)) / legs);
    const reach = Math.min(60, halfWidth(base, y) * 0.5 - 4);
    trail.push([Math.round(200 + (turn % 2 ? reach : -reach)), y]);
  }
  trail.push([200, TOP_Y]);
  return { height, base, trail };
}

/**
 * Another trail drawn as a fork: it leaves base camp, runs up just inside the mountain's left
 * (side 0) or right (side 1) edge, and meets the student's trail again under the summit.
 */
export function forkPath(shape: ClimbShape, side: 0 | 1): string {
  const sign = side === 0 ? -1 : 1;
  const lowY = shape.base - 46;
  const [startX, startY] = shape.trail[0];
  return `M${startX} ${startY}L${Math.round(200 + sign * (halfWidth(shape.base, lowY) - 26))} ${lowY}L${200 + sign * 8} 122L200 ${TOP_Y}`;
}

/** Half the mountain's width at a height: its peak is at (200, 62) and its foot is 372 wide. */
function halfWidth(base: number, y: number): number {
  return Math.max(0, ((y - PEAK_Y) / (base - PEAK_Y)) * 186);
}

export type ClimbPoint = { x: number; y: number; /** Which way the trail heads as it climbs here. */ heading: "left" | "right" };

/** The point on the trail at a height. */
export function trailPoint(shape: ClimbShape, y: number): ClimbPoint {
  const { trail } = shape;
  const top = trail[trail.length - 1];
  const clamped = Math.min(trail[0][1], Math.max(top[1], y));
  for (let index = 0; index < trail.length - 1; index++) {
    const [x1, y1] = trail[index];
    const [x2, y2] = trail[index + 1];
    if (clamped <= y1 && clamped >= y2) {
      const share = y1 === y2 ? 0 : (y1 - clamped) / (y1 - y2);
      return { x: Math.round(x1 + (x2 - x1) * share), y: Math.round(clamped), heading: x2 < x1 ? "left" : "right" };
    }
  }
  return { x: top[0], y: top[1], heading: "right" };
}

export type MarkerPlace = ClimbPoint & { /** The side its label is drawn on. */ label: "left" | "right" };
export type ClimbLayout = { points: MarkerPlace[]; climber: ClimbPoint; sherpa: { x: number; y: number } };

/** Room a label takes beside its marker, and the room Sherpa John takes around his feet. */
const LABEL = { gap: 16, width: 104, half: 10 } as const;
const SHERPA = { half: 20, up: 54, down: 6, away: 50 } as const;
const MARKER = 17;

/**
 * A place for each of `count` markers, evenly spaced by height so two labels never share a line;
 * the climber's place, on the trail just below the marker being walked toward; and Sherpa John's,
 * near the climber: the first spot that is on the mountain and clear of every marker. A label goes
 * on the side the trail is heading, unless John is standing there.
 */
export function layoutClimb(shape: ClimbShape, count: number, climber: number): ClimbLayout {
  const firstY = shape.base - 30;
  const lastY = 96;
  const gap = count > 0 ? (firstY - lastY) / count : 0;
  const stand = count === 0 ? trailPoint(shape, firstY) : trailPoint(shape, firstY - Math.min(count, Math.max(0, climber)) * gap);
  const spots = Array.from({ length: count }, (_, index) => trailPoint(shape, firstY - (index + 0.5) * gap));
  const side = stand.heading === "left" ? 1 : -1;
  const tries = [0, 22, 44, 70, 100, 140].flatMap((down) => [side, -side, side * 1.5, -side * 1.5].map((dx) => ({ x: Math.round(stand.x + dx * SHERPA.away), y: stand.y + down })));
  const clear = (spot: { x: number; y: number }): boolean => Math.abs(spot.x - 200) + SHERPA.half <= halfWidth(shape.base, spot.y - SHERPA.up / 2) && spot.y <= shape.base - 4
    && spots.every((point) => point.x + MARKER <= spot.x - SHERPA.half || point.x - MARKER >= spot.x + SHERPA.half || point.y + MARKER <= spot.y - SHERPA.up || point.y - MARKER >= spot.y + SHERPA.down);
  const sherpa = tries.find(clear) ?? tries[0];
  const points = spots.map((point): MarkerPlace => {
    const from = point.heading === "left" ? point.x - LABEL.gap - LABEL.width : point.x + LABEL.gap;
    const hitsJohn = from < sherpa.x + SHERPA.half && from + LABEL.width > sherpa.x - SHERPA.half
      && point.y - LABEL.half < sherpa.y + SHERPA.down && point.y + LABEL.half > sherpa.y - SHERPA.up;
    return { ...point, label: hitsJohn ? (point.heading === "left" ? "right" : "left") : point.heading };
  });
  return { points, climber: stand, sherpa };
}

export type ClimbWindow = { x: number; y: number; width: number; height: number };

/** The whole mountain. */
export function wholeWindow(shape: ClimbShape): ClimbWindow {
  return { x: 0, y: 0, width: CLIMB_WIDTH, height: shape.height };
}

/**
 * The part of the mountain around the student: the last marker passed, the climber, Sherpa John
 * and the next few markers (`ahead` of them). Always the same shape of window, so zooming never
 * changes the frame. A mountain small enough to fit is shown whole.
 */
export function focusWindow(shape: ClimbShape, layout: ClimbLayout, climber: number, ahead = 4): ClimbWindow {
  const { points } = layout;
  const ratio = 10 / 9;
  const low = climber <= 0 ? shape.base + 30 : points[Math.min(points.length, climber) - 1].y + 34;
  const high = climber + ahead > points.length ? 0 : points[climber + ahead - 1].y - 34;
  const bottom = Math.min(shape.height, Math.max(low, layout.sherpa.y + 16));
  const height = Math.min(shape.height, Math.max(190, bottom - Math.max(0, high)));
  const width = Math.min(CLIMB_WIDTH, height * ratio);
  if (height >= shape.height - 40) return wholeWindow(shape);
  const y = Math.max(0, Math.min(shape.height - height, bottom - height));
  const inside = points.filter((point) => point.y >= y && point.y <= y + height).map((point) => point.x);
  const xs = [...inside, layout.climber.x, layout.sherpa.x];
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  const x = Math.max(0, Math.min(CLIMB_WIDTH - width, middle - width / 2));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

// ---- The summit label, and the other trails as forks.

/** "About 3 years to the summit", from the time this trail has left for this student. */
export function summitText(trail: Trail): string {
  const years = trail.years_to_start;
  if (years.high <= 0) return "The summit is within reach now";
  const span = formatYears(years);
  return span.startsWith("up to") ? `Up to ${span.slice(6)} to the summit` : `About ${span} to the summit`;
}

const middle = (range: { low: number; high: number }): number => (range.low + range.high) / 2;

/** One line on how another trail differs from the student's own: time to the first paycheck, and tuition. */
export function compareTrail(current: Trail, other: Trail, study: StudyOption): string {
  const gap = middle(other.years_to_start) - middle(current.years_to_start);
  const years = (Math.sign(gap) * Math.round(Math.abs(gap) * 2)) / 2 || 0;
  const time = years === 0 ? "About the same time" : `About ${Math.abs(years)} year${Math.abs(years) === 1 ? "" : "s"} ${years > 0 ? "longer" : "sooner"}`;
  const mine = costFor(current, study);
  const theirs = costFor(other, study);
  if (!mine || !theirs) return `${time} than your trail. No tuition figure to compare.`;
  const money = Math.round((middle(theirs.tuition) - middle(mine.tuition)) / 100) * 100;
  if (years === 0 && money === 0) return "About the same time and tuition as your trail.";
  const tuition = money === 0 ? "about the same tuition" : `about ${formatMoney(Math.abs(money))} ${money > 0 ? "more" : "less"} in tuition`;
  return `${time}, with ${tuition}, compared with your trail.`;
}

// ---- Sherpa John's tips.

export type Tip = { id: string; kind: ClimbKind; text: string; stages?: LifeStage[]; action?: "resume" };
export const TIPS = tipData.tips as Tip[];
export const TIPS_LABEL: string = tipData.label;

/**
 * The tips for the next step, in the order John gives them: one with something to do right now
 * (the résumé) first, then those written for this life stage, then the ones for everyone. A tip written for another stage is left out.
 */
export function tipsFor(kind: ClimbKind, lifeStage: LifeStage | null, tips: readonly Tip[] = TIPS): Tip[] {
  const mine = tips.filter((tip) => tip.kind === kind && (!tip.stages || (lifeStage !== null && tip.stages.includes(lifeStage))));
  const rank = (tip: Tip): number => (tip.action ? 0 : tip.stages ? 1 : 2);
  return [...mine].sort((a, b) => rank(a) - rank(b));
}

/** The tip at a turn, going round again after the last one. Null when there are none. */
export function tipAt(tips: readonly Tip[], turn: number): Tip | null {
  return tips.length ? tips[((turn % tips.length) + tips.length) % tips.length] : null;
}
