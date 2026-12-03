import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { DialogueBox } from "../guide/DialogueBox";
import {
  buildClimb, buildScene, idleWindow, markerName, routeYears, spotAt, STAIR_RISE, summitText, tipAt, tipsFor, TIPS_LABEL, wholeWindow,
  type ClimbMarker, type ClimbScene, type ClimbWindow, type Spot,
} from "./climb";
import {
  CAMP_DONE, CAMP_LATER, CLIMBER, CLOUD_A, CLOUD_B, FIRE, FLAG_CHECKIN, FLAG_CHECKIN_DONE, FLAG_SKIPPED, FLAG_STEP, FLAG_STEP_DONE, NEW_TERM_SIGN, NEXT_ARROW,
  PINE_LARGE, PINE_SMALL, runs, SHERPA_JOHN, SMOKE, SPARKLE, SUMMIT_FLAG, TIP_CUE, type Sprite,
} from "./climbArt";
import type { LifeStage, MilestoneKind, Trail } from "./contract";
import { MILESTONE_KINDS, RATINGS } from "./model";
import { RatingBadge } from "./parts";
import type { SavedCheckin } from "./storage";
import "./climb.css";

type Props = {
  trail: Trail;
  /** The destination career, written on the summit banner. */
  career: string;
  /** Ticked milestone ids. */
  done: readonly string[];
  onToggle: (id: string) => void;
  /** Saved check-ins, oldest first. */
  checkins: readonly SavedCheckin[];
  /** Credits finished, when the student gave them. */
  credits: number | null;
  lifeStage: LifeStage | null;
  onCheckIn: () => void;
  /** Milestones marked "doesn’t apply to me", and the way to mark one. Without `onSkip` the choice is left out. */
  skipped?: readonly string[];
  onSkip?: (id: string) => void;
};

// ---- colours of the scenery (the sprites carry their own, in climbArt.ts)
const SKY = ["#7FC8F8", "#A6DAFA", "#CDEBFC"] as const;
const FAR = "#8FA6C9";
const FAR_SNOW = "#F4F7FB";
const ROCK = "#5B6B8C";
const ROCK_SHADE = "#46557A";
const SNOW = "#E9EEF6";
const SNOW_SHADE = "#C3CEE2";
const GRASS = "#2E7D4F";
const GRASS_SHADE = "#1F5B3A";
const DIRT = "#E9DDBF";
const DIRT_EDGE = "#B89B6A";
/** Ink at one part in four: the shadow under a ledge, flat on either face of the mountain. */
const LEDGE_SHADOW = "#14213D40";

/** The idle view's size in art pixels: four screen pixels to the art pixel on a desktop, a closer crop on a phone. */
const IDLE_WIDE = { width: 192, height: 108 };
const IDLE_NARROW = { width: 152, height: 116 };
const NARROW_QUERY = "(max-width: 620px)";
/** The frame is never wider or taller than this, in screen pixels: a tall mountain gets a narrower frame. */
const STAGE_WIDTH = 768;
const STAGE_HEIGHT = 660;
const ZOOM_MS = 450;
const WALK_MS = 1100;

/** True where movement is welcome and the browser can time it. */
function canAnimate(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && typeof window.requestAnimationFrame === "function"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Numbers that glide to their target over `ms`, or jump there when movement is off. */
function useGlide(target: readonly number[], ms: number): number[] {
  const [value, setValue] = useState<number[]>(() => [...target]);
  const current = useRef<number[]>([...target]);
  const key = target.join(",");
  const animate = canAnimate();
  useEffect(() => {
    const goal = key.split(",").map(Number);
    if (!animate) { current.current = goal; setValue(goal); return undefined; }
    const from = current.current;
    const began = window.performance.now();
    let frame = 0;
    const tick = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - began) / ms));
      const eased = share < 0.5 ? 2 * share * share : 1 - (2 - 2 * share) ** 2 / 2;
      const next = goal.map((end, index) => (from[index] ?? end) + (end - (from[index] ?? end)) * eased);
      current.current = next;
      setValue(next);
      if (share < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [key, ms, animate]);
  return animate ? value : [...target];
}

/** True on a phone-sized screen. Stays false where the browser cannot say. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(NARROW_QUERY);
    const update = (): void => setNarrow(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

const SPRITES: Readonly<Record<string, Sprite>> = {
  john: SHERPA_JOHN, climber: CLIMBER, campLater: CAMP_LATER, campDone: CAMP_DONE, smoke: SMOKE, fire: FIRE, step: FLAG_STEP, stepDone: FLAG_STEP_DONE,
  checkin: FLAG_CHECKIN, checkinDone: FLAG_CHECKIN_DONE, skipped: FLAG_SKIPPED, summit: SUMMIT_FLAG, sparkle: SPARKLE, arrow: NEXT_ARROW, cue: TIP_CUE,
  pineSmall: PINE_SMALL, pineLarge: PINE_LARGE, cloudA: CLOUD_A, cloudB: CLOUD_B, sign: NEW_TERM_SIGN,
};
type SpriteName = keyof typeof SPRITES;

/** Every sprite frame, drawn once as rects and reused wherever it appears. */
function SpriteDefs({ uid }: { uid: string }) {
  return <defs>
    {Object.entries(SPRITES).flatMap(([name, sprite]) => sprite.frames.map((frame, index) => <g key={`${name}-${index}`} id={`${uid}-${name}-${index}`}>
      {runs(frame).map((run) => <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={run.w} height={1} fill={run.fill} />)}
    </g>))}
  </defs>;
}

type StampProps = {
  uid: string;
  name: SpriteName;
  /** Where the sprite's foot goes: the top of the trail. */
  x: number;
  y: number;
  /** Mirror it, to face left. */
  flip?: boolean;
  /** Seconds for one frame swap. Sprites with one frame ignore it. */
  beat?: number;
  /** Start part-way through the swap, so neighbours do not move together. */
  offset?: number;
  className?: string;
};

/** One sprite on the scene, standing on its foot, swapping between its two frames. */
function Stamp({ uid, name, x, y, flip = false, beat = 0.9, offset = 0, className }: StampProps) {
  const sprite = SPRITES[name];
  const transform = flip ? `translate(${x + sprite.foot.x + 1} ${y - sprite.foot.y - 1}) scale(-1 1)` : `translate(${x - sprite.foot.x} ${y - sprite.foot.y - 1})`;
  const timing: CSSProperties = { animationDuration: `${beat * 2}s`, animationDelay: `${-offset}s` };
  return <g transform={transform} className={className}>
    <use href={`#${uid}-${name}-0`} className={sprite.frames.length > 1 ? "climb-fa" : undefined} style={sprite.frames.length > 1 ? timing : undefined} />
    {sprite.frames.length > 1 && <use href={`#${uid}-${name}-1`} className="climb-fb" style={timing} />}
  </g>;
}

/** Where the clouds sit, as shares of the scene's width and of the sky's height. */
const CLOUDS = [{ x: 0.06, y: 0.14 }, { x: 0.36, y: 0.07 }, { x: 0.66, y: 0.17 }, { x: 0.86, y: 0.3 }, { x: 0.02, y: 0.46 }, { x: 0.9, y: 0.6 }] as const;

const noise = (value: number): number => { const x = Math.sin(value * 91.7 + 13.1) * 9301.3; return x - Math.floor(x); };

/** Everything that never moves: sky, the far range, the mountain with its snow, the trail and the trees. */
function scenery(scene: ClimbScene, uid: string): { sky: ReactElement[]; land: ReactElement[] } {
  const { width, height, ground, rows, summit } = scene;
  const sky: ReactElement[] = [];
  let out: ReactElement[] = sky;
  let key = 0;
  const rect = (x: number, y: number, w: number, h: number, fill: string): void => { if (w > 0 && h > 0) out.push(<rect key={key++} x={x} y={y} width={w} height={h} fill={fill} />); };

  // Sky: three flat bands, with a row of alternating blocks where two meet.
  const band = Math.round(ground / 3 / 2) * 2;
  SKY.forEach((fill, index) => rect(0, index * band, width, index === 2 ? height - 2 * band : band, fill));
  for (let index = 1; index <= 2; index++) for (let x = 0; x < width; x += 8) rect(x, index * band - 2, 4, 2, SKY[index]);

  // The far range: paler peaks behind, each with a snow cap.
  const tall = ground - summit.y;
  const peaks = [{ x: 0.03, h: 0.4 }, { x: 0.2, h: 0.24 }, { x: 0.83, h: 0.28 }, { x: 0.98, h: 0.46 }];
  peaks.forEach((peak, index) => {
    const top = Math.round((ground - tall * peak.h) / 2) * 2;
    const middle = Math.round((width * peak.x) / 2) * 2;
    for (let y = top; y < ground; y += 2) {
      const half = 2 + Math.round(((y - top) * 1.25) / 2) * 2 + (noise(index * 50 + y) > 0.7 ? 2 : 0);
      rect(middle - half, y, half * 2, 2, FAR);
      const cap = Math.round(tall * peak.h * 0.2);
      const left = y - top;
      if (left < cap) rect(middle - half, y, half * 2, 2, FAR_SNOW);
      else if (left < cap + 6) rect(middle - half + (left - cap) * 2 + 2, y, Math.max(0, half - (left - cap) * 3), 2, FAR_SNOW);
    }
  });

  // The mountain, row by row: rock on the lit side, darker rock past the ridge.
  const land: ReactElement[] = [];
  out = land;
  rows.forEach((row) => {
    rect(row.left, row.y, row.shade - row.left, 2, ROCK);
    rect(row.shade, row.y, row.right - row.shade, 2, ROCK_SHADE);
  });
  // Snow lies along the top of the mountain, deepest by the summit, with a stepped lower edge.
  const first = Math.min(...rows.map((row) => row.left));
  const last = Math.max(...rows.map((row) => row.right));
  for (let x = Math.floor(first / 4) * 4; x < last; x += 4) {
    const away = Math.abs(x + 2 - summit.x);
    const depth = Math.round((20 - away * 0.16 + [0, 4, 2, 6, 2, 0, 4, 8, 4, 2][Math.abs(x / 4) % 10]) / 2) * 2;
    if (depth < 4) continue;
    for (const column of [x, x + 2]) {
      const top = rows.find((row) => row.left <= column && column < row.right);
      if (top && top.y - summit.y < 50) rect(column, top.y, 2, depth, column >= top.shade ? SNOW_SHADE : SNOW);
    }
  }
  // A few cracks and drifts, so the face is not one flat colour.
  rows.forEach((row, index) => {
    const roll = noise(index * 7 + 3);
    if (roll > 0.3 || row.y - summit.y < 30) return;
    const span = row.shade - row.left - 20;
    if (span > 12) rect(Math.round((row.left + 8 + noise(index * 13) * span) / 2) * 2, row.y, roll < 0.2 ? 8 : 4, 2, ROCK_SHADE);
    const dark = row.right - row.shade - 16;
    if (dark > 10 && roll < 0.25) rect(Math.round((row.shade + 6 + noise(index * 29) * dark) / 2) * 2, row.y, 6, 2, ROCK);
  });

  // The ground the mountain stands on.
  rect(0, ground, width, height - ground, GRASS);
  for (let x = 0; x < width; x += 6) if (noise(x * 3.3) > 0.45) rect(x, ground + 4 + Math.round(noise(x) * 6) * 2, 4, 2, GRASS_SHADE);

  // The trail: ledges for the camps, then every level strip of the switchbacks, dirt over its darker edge.
  // Under each level stretch the rock falls away in shadow, so the trail reads as a ledge cut into the face.
  [...scene.ledges, ...scene.treads].forEach((tread) => {
    const thick = tread.stair ? STAIR_RISE : 2;
    if (!tread.stair) rect(tread.x, tread.y + 3, tread.w, 3, LEDGE_SHADOW);
    rect(tread.x, tread.y + thick, tread.w, 1, DIRT_EDGE);
    rect(tread.x, tread.y, tread.w, thick, DIRT);
  });

  // Pines: tall ones on the ground beside the mountain, small ones along the front.
  const base = Math.max(...rows.map((row) => row.right)) - scene.centre;
  const pine = (name: SpriteName, x: number, y: number): void => { out.push(<Stamp key={key++} uid={uid} name={name} x={x} y={y} />); };
  for (let x = 8; x < width - 4; x += 13) {
    const outside = Math.abs(x - scene.centre) > base + 4;
    const roll = noise(x * 1.7);
    if (outside && roll > 0.25) pine(roll > 0.6 ? "pineLarge" : "pineSmall", x, ground + 2 + Math.round(roll * 3) * 2);
  }
  for (let x = 5; x < width - 4; x += 17) if (noise(x * 5.1) > 0.35) pine("pineSmall", x + Math.round(noise(x) * 6), height - 3);
  return { sky, land };
}

const sameWindow = (a: ClimbWindow, b: ClimbWindow): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * The plan as one climb, drawn as pixel art: a mountain, a trail of switchbacks up it, a camp at
 * each stage and a flag for each step, with the destination on the summit flag. It opens on the
 * student's own switchback, with one card underneath for what comes next. "See the whole
 * mountain" zooms out to every switchback. Every marker is a button; Sherpa John, who stands by
 * the climber, gives a tip for the next step in John's usual dialogue box.
 */
export function TheClimb({ trail, career, done, onToggle, checkins, credits, lifeStage, onCheckIn, skipped = [], onSkip }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const climb = useMemo(() => buildClimb(trail, done, checkins, credits, skipped), [trail, done, checkins, credits, skipped]);
  const scene = useMemo(() => buildScene(climb.markers, routeYears(trail), climb.climber), [climb.markers, climb.climber, trail]);
  const backdrop = useMemo(() => scenery(scene, uid), [scene, uid]);
  // Built once: the camera and the walk re-render this component on every frame.
  const defs = useMemo(() => <SpriteDefs uid={uid} />, [uid]);
  const narrow = useNarrow();
  const [whole, setWhole] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [turn, setTurn] = useState(0);

  // The camera: the student's own switchback, or the whole mountain.
  const idle = useMemo(() => idleWindow(scene, climb.climber, narrow ? IDLE_NARROW : IDLE_WIDE), [scene, climb.climber, narrow]);
  const all = wholeWindow(scene);
  const canZoom = !sameWindow(idle, all);
  const aim = whole || !canZoom ? all : idle;
  const [vx, vy, vw, vh] = useGlide([aim.x, aim.y, aim.width, aim.height], ZOOM_MS);
  const view: ClimbWindow = { x: vx, y: vy, width: vw, height: vh };
  const zoomedOut = !canZoom || whole;

  // The climber walks to wherever the next step is.
  const standAt = scene.stands[Math.min(scene.stands.length - 1, climb.climber)];
  const [walked] = useGlide([standAt], WALK_MS);
  const walking = Math.abs(walked - standAt) > 0.5;
  const climberSpot = spotAt(scene, Math.round(walked));
  const johnSpot = spotAt(scene, scene.sherpa[Math.min(scene.sherpa.length - 1, climb.climber)]);

  const next = climb.markers.find((marker) => marker.state === "next") ?? null;
  const chosen = climb.markers.find((marker) => marker.id === picked) ?? null;
  const shown = chosen ?? next;
  const tips = useMemo(() => tipsFor(climb.nextKind, lifeStage), [climb.nextKind, lifeStage]);
  const tip = tipAt(tips, turn);
  const rating = RATINGS[trail.rating];
  const progress = [
    climb.stepsTotal > 0 ? `${climb.stepsDone} of ${climb.stepsTotal} steps done` : null,
    climb.stepsSkipped > 0 ? `${climb.stepsSkipped} not for me` : null,
    climb.creditPercent !== null ? `${climb.creditPercent}% of credits` : null,
  ].filter(Boolean).join(" · ");

  // While Sherpa John is talking he has the foot of the screen: the page makes room, and the everyday John steps aside.
  useEffect(() => {
    if (!tipOpen) return undefined;
    document.body.classList.add("jb-docked", "climb-tip-open");
    window.dispatchEvent(new Event("careerquest:sherpa"));
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") setTipOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.classList.remove("jb-docked", "climb-tip-open"); window.removeEventListener("keydown", onKey); };
  }, [tipOpen]);

  const inView = (spot: Spot, above = 20): boolean => spot.x >= view.x + 2 && spot.x <= view.x + view.width - 2 && spot.y >= view.y + 6 && spot.y - above <= view.y + view.height;
  const place = (x: number, y: number): CSSProperties => ({ left: `${((x - view.x) / view.width) * 100}%`, top: `${((y - view.y) / view.height) * 100}%` });
  const size = (w: number, h: number): CSSProperties => ({ width: `${(w / view.width) * 100}%`, height: `${(h / view.height) * 100}%` });
  const flagName = (marker: ClimbMarker): SpriteName => marker.state === "skipped" ? "skipped"
    : marker.type === "milestone" ? (marker.state === "done" ? "stepDone" : "step")
      : marker.type === "checkin" ? "checkinDone" : "checkin";
  const stateWord = (marker: ClimbMarker): string => marker.state === "done" ? "Done" : marker.state === "skipped" ? "Doesn’t apply" : marker.state === "next" ? "Next up" : "Later";
  const kindWord = (marker: ClimbMarker): string => marker.type === "camp" ? `Camp · ${marker.short}`
    : marker.type === "milestone" ? `Step · ${MILESTONE_KINDS[marker.kind as MilestoneKind].label}`
      : marker.type === "checkin" ? "Past check-in" : "Next check-in";
  const isDone = shown?.milestoneId ? done.includes(shown.milestoneId) : false;
  const isSkipped = shown?.milestoneId ? !isDone && skipped.includes(shown.milestoneId) : false;
  const mark = (id: string): void => { onToggle(id); setPicked(null); };
  const skip = (id: string): void => { if (onSkip) onSkip(id); setPicked(null); };

  return <section className={`pw-panel climb${zoomedOut ? " is-whole" : " is-idle"}`} aria-labelledby="climb-title">
    <div className="climb-head">
      <div>
        <h2 id="climb-title">The climb</h2>
        <p><RatingBadge rating={trail.rating} compact /> <strong>{trail.name}</strong>{progress ? ` · ${progress}` : ""}</p>
      </div>
      {canZoom && <button type="button" className="climb-btn climb-zoom" aria-pressed={whole} onClick={() => setWhole(!whole)}>{whole ? "Back to my spot" : "See the whole mountain"}</button>}
    </div>

    <div className={`climb-stage${walking ? " is-walking" : ""}`} style={{ aspectRatio: `${view.width} / ${view.height}`, maxWidth: `${Math.round(Math.min(STAGE_WIDTH, (STAGE_HEIGHT * view.width) / view.height))}px` }}>
      <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        {defs}
        {backdrop.sky}
        {/* Clouds drift a little, in whole pixels, behind the mountain. */}
        {CLOUDS.map((cloud, index) => <g key={index} className="climb-cloud" style={{ animationDelay: `${-index * 5}s` }}>
          <Stamp uid={uid} name={index % 2 ? "cloudB" : "cloudA"} x={Math.round(scene.width * cloud.x)} y={Math.round(scene.ground * cloud.y)} />
        </g>)}
        {backdrop.land}
        {/* The summit flag, with a sparkle either side. */}
        <Stamp uid={uid} name="summit" x={scene.summit.x} y={scene.summit.y} beat={0.7} />
        <Stamp uid={uid} name="sparkle" x={scene.summit.x - 6} y={scene.summit.y - 20} beat={0.6} className="climb-twinkle" />
        <Stamp uid={uid} name="sparkle" x={scene.summit.x + 20} y={scene.summit.y - 12} beat={0.6} offset={0.5} className="climb-twinkle" />
        {climb.markers.map((marker, index) => {
          const spot = scene.places[index];
          if (marker.type === "camp") {
            const reached = marker.state === "done";
            return <g key={marker.id}>
              <Stamp uid={uid} name={reached ? "campDone" : "campLater"} x={spot.x} y={spot.y} beat={0.8} offset={index * 0.23} />
              {reached && <Stamp uid={uid} name="fire" x={spot.x + spot.face * 16} y={spot.y} beat={0.3} />}
              {reached && <Stamp uid={uid} name="smoke" x={spot.x + spot.face * 16} y={spot.y - 7} beat={0.8} />}
            </g>;
          }
          return <g key={marker.id}>
            {marker.type === "checkpoint" && scene.sign && <Stamp uid={uid} name="sign" x={scene.sign.x} y={scene.sign.y} />}
            <Stamp uid={uid} name={flagName(marker)} x={spot.x} y={spot.y} beat={0.7} offset={index * 0.31} />
          </g>;
        })}
        {next && <g transform={`translate(${scene.places[climb.markers.indexOf(next)].x + (next.type === "camp" ? 0 : 4)} ${scene.places[climb.markers.indexOf(next)].y - (next.type === "camp" ? 21 : 20)})`}>
          <g className="climb-bob"><Stamp uid={uid} name="arrow" x={0} y={0} /></g>
        </g>}
        <Stamp uid={uid} name="john" x={johnSpot.x} y={johnSpot.y} flip={climberSpot.x < johnSpot.x} beat={1.3} />
        {!tipOpen && <g transform={`translate(${johnSpot.x + (climberSpot.x < johnSpot.x ? -2 : 2)} ${johnSpot.y - 28})`}><g className="climb-bob"><Stamp uid={uid} name="cue" x={0} y={0} /></g></g>}
        <Stamp uid={uid} name="climber" x={climberSpot.x} y={climberSpot.y} flip={climberSpot.face < 0} beat={walking ? 0.12 : 0.6} className="climb-hiker" />
      </svg>

      <ol className="climb-markers" aria-label={`The ${rating.label.toLowerCase()} trail to ${career}, from the bottom up`}>
        {climb.markers.map((marker, index) => {
          const spot = scene.places[index];
          if (!inView(spot)) return null;
          const camp = marker.type === "camp";
          const label = camp ? marker.short : marker.type === "checkpoint" ? "New term?" : marker.label;
          return <li key={marker.id} style={{ ...place(spot.x + (camp ? 0 : 4), spot.y), ...size(camp ? 26 : 16, camp ? 18 : 18) }}>
            <button type="button" className={`climb-marker is-${marker.type} is-${marker.state}`} aria-pressed={chosen?.id === marker.id} aria-label={markerName(marker)} onClick={() => setPicked(marker.id)}>
              <span className={`climb-chip${camp ? " is-camp" : ""}`} aria-hidden="true">{label}</span>
            </button>
          </li>;
        })}
      </ol>
      {inView(scene.summit, 30) && <p className="climb-banner" style={place(scene.summit.x + 6, scene.summit.y - 27)}><strong>{career}</strong>{zoomedOut && <span>{summitText(trail)}</span>}</p>}
      {inView(johnSpot, 26) && <button type="button" className="climb-sherpa" style={{ ...place(johnSpot.x, johnSpot.y), ...size(22, 28) }} aria-expanded={tipOpen}
        aria-label="Ask Sherpa John for a tip" onClick={() => { setTurn(tipOpen ? turn + 1 : turn); setTipOpen(true); }} />}
    </div>

    <div className="climb-card" role="group" aria-label={chosen ? "The marker you picked" : "Next up"} aria-live="polite">
      {shown ? <>
        <p className="climb-card-kind">{kindWord(shown)}{chosen && shown.type !== "checkpoint" ? <span> · {stateWord(shown)}</span> : null}</p>
        <h3>{shown.state === "next" ? <><span className="climb-card-next">Next up:</span> {shown.label}</> : shown.label}</h3>
        {shown.timing && <p className="climb-card-when">{shown.timing}</p>}
        {shown.detail && <p className="climb-card-detail">{shown.detail}</p>}
        <div className="climb-card-actions">
          {shown.milestoneId && !isDone && !isSkipped && <button type="button" className="climb-btn is-primary" aria-label={`Done: ${shown.label}`} onClick={() => { if (shown.milestoneId) mark(shown.milestoneId); }}>Done</button>}
          {shown.milestoneId && !isDone && !isSkipped && onSkip && <button type="button" className="climb-btn" aria-label={`Doesn’t apply to me: ${shown.label}`} onClick={() => { if (shown.milestoneId) skip(shown.milestoneId); }}>Doesn’t apply to me</button>}
          {shown.milestoneId && isDone && <button type="button" className="climb-btn" aria-label={`Not done yet: ${shown.label}`} onClick={() => { if (shown.milestoneId) mark(shown.milestoneId); }}>Not done yet</button>}
          {shown.milestoneId && isSkipped && onSkip && <button type="button" className="climb-btn" aria-label={`It does apply to me: ${shown.label}`} onClick={() => { if (shown.milestoneId) skip(shown.milestoneId); }}>It does apply to me</button>}
          {!shown.milestoneId && (shown.type === "checkpoint" || shown.state === "next") && <button type="button" className="climb-btn is-primary" onClick={onCheckIn}>Go to the check-in <span aria-hidden="true">→</span></button>}
          {chosen && next && chosen.id !== next.id && <button type="button" className="climb-link" onClick={() => setPicked(null)}>Back to what’s next</button>}
        </div>
        {!shown.milestoneId && shown.type === "camp" && shown.state === "next" && <p className="climb-card-note">You reach this camp once the steps and credits below it are done. A check-in updates them.</p>}
      </> : climb.summit ? <>
        <p className="climb-card-kind">The summit</p>
        <h3>You’re at the summit.</h3>
        <p className="climb-card-detail">Every step on this trail is behind you. {career} is in reach.</p>
      </> : <>
        <p className="climb-card-kind">Getting started</p>
        <h3>This trail has no steps to show yet.</h3>
        <div className="climb-card-actions"><button type="button" className="climb-btn is-primary" onClick={onCheckIn}>Start with this term’s check-in <span aria-hidden="true">→</span></button></div>
      </>}
    </div>

    {tipOpen && tip && <div className="jb-dock climb-tip-dock">
      <DialogueBox floating lines={[tip.text]} label="Sherpa John’s tip" onDone={() => setTipOpen(false)} more={tips.length > 1 ? { label: "Another tip", onClick: () => setTurn(turn + 1) } : undefined} />
      <p className="climb-tip-note">{TIPS_LABEL}</p>
    </div>}
  </section>;
}
