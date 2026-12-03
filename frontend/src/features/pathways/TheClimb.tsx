import { useMemo, useState, type CSSProperties } from "react";
import johnHead from "../../assets/john-head-half.png";
import johnTalking from "../../assets/john-head-open.png";
import "../guide/guide.css";
import {
  buildClimb, CLIMB_WIDTH, climbShape, compareTrail, focusWindow, forkPath, layoutClimb, markerName, routeYears, summitText, tipAt, tipsFor, TIPS_LABEL, wholeWindow,
  type ClimbMarker, type ClimbWindow,
} from "./climb";
import type { LifeStage, MilestoneKind, Rating, StudyOption, Trail } from "./contract";
import { MILESTONE_KINDS, RATINGS } from "./model";
import { RatingBadge } from "./parts";
import type { SavedCheckin } from "./storage";
import "./climb.css";

type Props = {
  trail: Trail;
  /** The destination career, written on the summit flag. */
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
  /** Every trail to this career, so the others can be drawn as forks, priced under `study`. */
  trails?: readonly Trail[];
  study?: StudyOption;
  /** Changes the plan to another trail. Without it forks are not drawn. */
  onSwitchTrail?: (id: Rating) => void;
  /** Opens the résumé screen and comes back to the plan. Without it the résumé button is left out. */
  onResume?: () => void;
};

const INK = "#243b4b";
const place = (view: ClimbWindow, x: number, y: number): CSSProperties => ({ left: `${((x - view.x) / view.width) * 100}%`, top: `${((y - view.y) / view.height) * 100}%` });
const within = (view: ClimbWindow, x: number, y: number): boolean => x >= view.x + 6 && x <= view.x + view.width - 6 && y >= view.y + 6 && y <= view.y + view.height - 6;

/** A tent for a camp, a pennant for a step, a banner for a check-in. Colour comes from the marker's state. */
function MarkerIcon({ marker }: { marker: ClimbMarker }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" shapeRendering="crispEdges">
    {marker.type === "camp" && <><path d="M12 4L21 20H3Z" fill="currentColor" /><path d="M12 12L15 20H9Z" className="climb-icon-cut" /></>}
    {marker.type === "milestone" && <><rect x="6" y="3" width="3" height="18" fill="currentColor" /><path d="M9 4H20L16 8.5L20 13H9Z" fill="currentColor" /></>}
    {marker.type === "checkin" && <><rect x="5" y="3" width="3" height="18" fill="currentColor" /><rect x="8" y="4" width="12" height="9" fill="currentColor" /><path d="M10.5 8.5L13 11L17.5 6" fill="none" className="climb-icon-line" /></>}
    {marker.type === "checkpoint" && <><rect x="5" y="3" width="3" height="18" fill="currentColor" /><rect x="8" y="4" width="12" height="9" fill="currentColor" /><rect x="12" y="4" width="4" height="9" className="climb-icon-cut" /></>}
  </svg>;
}

/** The student: a small climber with a pack, drawn on a pixel grid. */
function ClimberSprite() {
  return <svg viewBox="0 0 16 22" aria-hidden="true" shapeRendering="crispEdges">
    <rect x="5" y="0" width="6" height="3" fill="#df5345" /><rect x="4" y="2" width="8" height="2" fill="#df5345" />
    <rect x="5" y="4" width="6" height="4" fill="#efb686" /><rect x="9" y="5" width="1" height="1" fill={INK} />
    <rect x="1" y="8" width="4" height="7" fill="#79512e" />
    <rect x="4" y="8" width="8" height="8" fill="#ffe066" /><rect x="12" y="9" width="2" height="5" fill="#ffe066" />
    <rect x="4" y="16" width="3" height="4" fill={INK} /><rect x="9" y="16" width="3" height="4" fill={INK} />
    <rect x="3" y="20" width="4" height="2" fill="#79512e" /><rect x="9" y="20" width="4" height="2" fill="#79512e" />
  </svg>;
}

/** Sherpa John: his own head in a fur-trimmed hood, on a parka with a pack and a walking pole. */
function SherpaJohn({ talking }: { talking: boolean }) {
  return <span className="climb-john">
    <span className="climb-john-hood"><img src={talking ? johnTalking : johnHead} alt="" draggable={false} /></span>
    <svg viewBox="0 0 36 28" aria-hidden="true" shapeRendering="crispEdges">
      <rect x="2" y="2" width="8" height="15" fill="#79512e" stroke={INK} strokeWidth="1.5" />
      <rect x="8" y="0" width="20" height="18" fill="#a83b2e" stroke={INK} strokeWidth="1.5" />
      <rect x="17" y="0" width="2" height="18" fill="#fff8e4" />
      <rect x="26" y="3" width="6" height="11" fill="#a83b2e" stroke={INK} strokeWidth="1.5" />
      <rect x="27" y="13" width="5" height="4" fill="#fff8e4" stroke={INK} strokeWidth="1" />
      <rect x="32" y="2" width="2" height="26" fill={INK} />
      <rect x="10" y="18" width="7" height="7" fill={INK} /><rect x="19" y="18" width="7" height="7" fill={INK} />
      <rect x="8" y="24" width="9" height="4" fill="#79512e" /><rect x="19" y="24" width="9" height="4" fill="#79512e" />
    </svg>
  </span>;
}

/**
 * The plan as one climb: base camp at the bottom, the destination on the summit flag, and the
 * chosen trail between them with a camp for each stage and a flag for each step. It opens zoomed
 * in on where the student is; "See the whole mountain" shows the full route and the other trails
 * as forks. Every marker is a button that shows its detail in the panel beside the mountain, and
 * Sherpa John stands by the climber with a tip for whatever comes next.
 */
export function TheClimb({ trail, career, done, onToggle, checkins, credits, lifeStage, onCheckIn, skipped = [], onSkip, trails = [], study = "public_in_state", onSwitchTrail, onResume }: Props) {
  const climb = useMemo(() => buildClimb(trail, done, checkins, credits, skipped), [trail, done, checkins, credits, skipped]);
  const shape = useMemo(() => climbShape(routeYears(trail)), [trail]);
  const layout = useMemo(() => layoutClimb(shape, climb.markers.length, climb.climber), [shape, climb.markers.length, climb.climber]);
  const [whole, setWhole] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [turn, setTurn] = useState(0);

  const focus = useMemo(() => focusWindow(shape, layout, climb.climber), [shape, layout, climb.climber]);
  const canZoom = focus.height < shape.height;
  const view = whole || !canZoom ? wholeWindow(shape) : focus;
  const zoomedOut = view.height === shape.height;
  const forks = onSwitchTrail && zoomedOut ? trails.filter((item) => item.id !== trail.id).slice(0, 2) : [];
  const fork = forks.find((item) => `fork-${item.id}` === picked) ?? null;
  const fallback = climb.markers.find((marker) => marker.state === "next") ?? climb.markers[climb.markers.length - 1] ?? null;
  const selected = fork ? null : climb.markers.find((marker) => marker.id === picked) ?? fallback;
  const tips = useMemo(() => tipsFor(climb.nextKind, lifeStage), [climb.nextKind, lifeStage]);
  const tip = tipAt(tips, turn);
  const rating = RATINGS[trail.rating];
  const { base } = shape;
  const path = shape.trail.map(([x, y], index) => `${index ? "L" : "M"}${x} ${y}`).join("");
  const isDone = selected?.milestoneId ? done.includes(selected.milestoneId) : false;
  const isSkipped = selected?.milestoneId ? !isDone && skipped.includes(selected.milestoneId) : false;
  const progress = [
    climb.stepsTotal > 0 ? `${climb.stepsDone} of ${climb.stepsTotal} steps done` : null,
    climb.stepsSkipped > 0 ? `${climb.stepsSkipped} not for me` : null,
    climb.creditPercent !== null ? `${climb.creditPercent}% of credits` : null,
  ].filter(Boolean).join(" · ");
  const stateWord = (marker: ClimbMarker): string => marker.state === "done" ? "✓ Done" : marker.state === "skipped" ? "Doesn’t apply" : marker.state === "next" ? "Next" : "Later";
  const sherpaShown = within(view, layout.sherpa.x, layout.sherpa.y - 10);

  return <section className={`pw-panel climb climb-${trail.rating}`} aria-labelledby="climb-title" style={{ "--climb-color": rating.color } as CSSProperties}>
    <div className="climb-head">
      <h2 id="climb-title">The climb</h2>
      <p><RatingBadge rating={trail.rating} compact /> <strong>{trail.name}</strong>{progress ? ` · ${progress}` : ""}</p>
      {canZoom && <button type="button" className="text-button climb-zoom" aria-pressed={whole} onClick={() => { setWhole(!whole); if (picked?.startsWith("fork-")) setPicked(null); }}>
        {whole ? "Back to where I am" : "See the whole mountain"}</button>}
    </div>
    <div className="climb-layout">
      <div className={zoomedOut ? "climb-mountain is-whole" : "climb-mountain is-focus"} key={zoomedOut ? "whole" : "focus"} style={{ aspectRatio: `${view.width} / ${view.height}` }}>
        <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} aria-hidden="true">
          <rect width={CLIMB_WIDTH} height={shape.height} fill="#76c9f2" />
          <path d="M14 96H40V84H78V96H96V108H14ZM318 124H344V112H378V124H392V136H318Z" fill="#fff9d9" />
          <g transform={`translate(0 ${base - 432})`}>
            <path d="M-20 432L62 300L150 432ZM270 432L352 280L430 432Z" fill="#7084b0" />
            <path d="M62 300L80 329H44ZM352 280L368 311H336Z" fill="#e6f4e8" />
          </g>
          <path d={`M14 ${base}L200 62L386 ${base}Z`} fill="#f6fbff" />
          <path d={`M200 62L386 ${base}H262Z`} fill="#d7e8f3" />
          <path d={`M14 ${base}L200 62L386 ${base}`} fill="none" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
          <path d="M200 62L226 114L210 106L200 126L190 106L174 114Z" fill="#ffffff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
          {/* The other trails: thin dashed lines that leave base camp and meet again at the summit. */}
          {forks.map((item, index) => <path key={item.id} fill="none" stroke={RATINGS[item.rating].color} strokeWidth="3" strokeDasharray="3 6" strokeLinecap="round" strokeLinejoin="round"
            d={forkPath(shape, index === 0 ? 0 : 1)} />)}
          <path d={path} fill="none" stroke={INK} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
          <path d={path} fill="none" stroke={rating.color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <path d={path} fill="none" stroke="#fff8e4" strokeWidth="2" strokeDasharray="7 7" strokeLinecap="round" />
          <g transform={`translate(0 ${base - 432})`}>
            <path d="M-4 432H60L130 424L200 432L290 426L404 432V530H-4Z" fill="#9acb55" stroke={INK} strokeWidth="5" />
            {[34, 318, 366].map((x, index) => <g key={x} transform={`translate(${x} ${index % 2 ? 428 : 422})`}>
              <rect x="-3" y="-2" width="6" height="16" fill="#79512e" />
              <path d="M-14 0L0-26L14 0ZM-11-12L0-34L11-12Z" fill="#18664d" stroke={INK} strokeWidth="2.5" />
            </g>)}
            {/* Base camp: a hut where the trail starts. */}
            <g transform="translate(150 420)">
              <rect x="-15" y="-4" width="30" height="20" fill="#fff8e4" stroke={INK} strokeWidth="3" />
              <path d="M-20-4L0-20L20-4Z" fill="#df5345" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
              <rect x="-4" y="5" width="8" height="11" fill={INK} />
            </g>
          </g>
          {/* The summit flag. */}
          <g transform="translate(200 62)">
            <rect x="-2" y="-26" width="4" height="28" fill={INK} />
            <path d="M2-26H26L19-18L26-10H2Z" fill="#df5345" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          </g>
        </svg>

        {view.y <= 20 && <p className="climb-summit" style={place(view, 200, 4)}><strong>{career}</strong><span>{summitText(trail)}</span></p>}
        {within(view, 150, base + 20) && <span className="climb-basecamp" style={place(view, 150, base + 19)} aria-hidden="true">Base camp</span>}
        <ol className="climb-markers" aria-label={`The ${rating.label.toLowerCase()} trail to ${career}, from base camp up`}>
          {climb.markers.map((marker, index) => {
            const point = layout.points[index];
            if (!within(view, point.x, point.y)) return null;
            const isSelected = selected?.id === marker.id;
            return <li key={marker.id} style={place(view, point.x, point.y)}>
              <button type="button" className={`climb-marker climb-${marker.type} is-${marker.state}`} aria-pressed={isSelected} aria-label={markerName(marker)}
                onClick={() => setPicked(marker.id)} onFocus={() => setPicked(marker.id)}>
                <MarkerIcon marker={marker} />
                {marker.state === "done" && marker.type !== "checkin" && <span className="climb-tick" aria-hidden="true">✓</span>}
                {marker.state === "skipped" && <span className="climb-tick" aria-hidden="true">–</span>}
                {marker.short && <span className={`climb-label to-${point.label}`} aria-hidden="true">{marker.short}</span>}
              </button>
            </li>;
          })}
        </ol>
        {forks.map((item, index) => <button key={item.id} type="button" className="climb-fork" aria-pressed={fork?.id === item.id}
          style={place(view, 200, base + 42 + index * 27)} onClick={() => setPicked(`fork-${item.id}`)} aria-label={`Another trail: ${RATINGS[item.rating].label}, ${item.name}`}>
          <span aria-hidden="true" style={{ color: RATINGS[item.rating].color }}>{RATINGS[item.rating].symbol}</span> <span>{item.name}</span>
        </button>)}
        {within(view, layout.climber.x, layout.climber.y - 6) && <span className="climb-climber" style={place(view, layout.climber.x + (layout.sherpa.x >= layout.climber.x ? 16 : -16), layout.climber.y)}><ClimberSprite /></span>}
        {sherpaShown && <button type="button" className="climb-sherpa" style={place(view, layout.sherpa.x, layout.sherpa.y)} aria-expanded={tipOpen} aria-controls="climb-tip"
          aria-label="Sherpa John: get a tip" onClick={() => setTipOpen(!tipOpen)}>
          <SherpaJohn talking={tipOpen} />
          {!tipOpen && <span className="climb-sherpa-cue" aria-hidden="true">Tip!</span>}
        </button>}
      </div>

      <div className="climb-side">
        <p className="climb-key" aria-hidden="true">
          <span><i className="climb-swatch is-done">✓</i> Done</span><span><i className="climb-swatch is-next" /> Next</span><span><i className="climb-swatch is-later" /> Later</span>
          {climb.stepsSkipped > 0 && <span><i className="climb-swatch is-skipped">–</i> Doesn’t apply</span>}
        </p>
        {fork ? <div className="climb-detail" role="group" aria-label="Another trail" aria-live="polite">
          <p className="climb-detail-kind">Another trail to {career}</p>
          <h3><RatingBadge rating={fork.rating} compact /> {fork.name}</h3>
          <p className="climb-detail-text">{compareTrail(trail, fork, study)}</p>
          <button type="button" className="primary-button" onClick={() => { if (onSwitchTrail) onSwitchTrail(fork.id); setPicked(null); setWhole(false); }}>Switch to this trail</button>
        </div> : selected ? <div className={`climb-detail is-${selected.state}`} role="group" aria-label="The marker you picked" aria-live="polite">
          <p className="climb-detail-kind">
            {selected.type === "camp" ? `Camp · ${selected.short}` : selected.type === "milestone" ? <><span aria-hidden="true">{MILESTONE_KINDS[selected.kind as MilestoneKind].symbol}</span> Step · {MILESTONE_KINDS[selected.kind as MilestoneKind].label}</>
              : selected.type === "checkin" ? "Past check-in" : "Next checkpoint"}
            {selected.type !== "checkpoint" && <span className="climb-detail-state">{stateWord(selected)}</span>}
          </p>
          <h3>{selected.label}</h3>
          {selected.timing && <p className="climb-detail-when">{selected.timing}</p>}
          {selected.detail && <p className="climb-detail-text">{selected.detail}</p>}
          {selected.milestoneId && <div className="climb-detail-marks">
            <label className="climb-detail-tick">
              <input type="checkbox" checked={isDone} aria-label={`Done: ${selected.label}`} onChange={() => { if (selected.milestoneId) onToggle(selected.milestoneId); }} />
              <span aria-hidden="true">Done</span>
            </label>
            {onSkip && <label className="climb-detail-tick climb-detail-skip">
              <input type="checkbox" checked={isSkipped} aria-label={`Doesn’t apply to me: ${selected.label}`} onChange={() => { if (selected.milestoneId) onSkip(selected.milestoneId); }} />
              <span aria-hidden="true">Doesn’t apply to me</span>
            </label>}
          </div>}
          {selected.type === "checkpoint" && <button type="button" className="primary-button" onClick={onCheckIn}>Go to the check-in <span aria-hidden="true">→</span></button>}
        </div> : <p className="pw-note">This trail has no steps to show yet. Start with this term’s check-in.</p>}
        {(climb.laterSteps > 0 || climb.earlierSteps > 0) && <p className="pw-note climb-more">
          {[climb.earlierSteps > 0 ? `${climb.earlierSteps} earlier step${climb.earlierSteps === 1 ? "" : "s"} passed` : null,
            climb.laterSteps > 0 ? `+${climb.laterSteps} later step${climb.laterSteps === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}: see the list below.
        </p>}
        {climb.summit && <p className="climb-summit-note">Every step is behind you. You’re at the summit.</p>}

        <div id="climb-tip" className="climb-tip">
          {tipOpen && tip ? <section className="jb-box" aria-label="Sherpa John’s tip">
            <div className="jb-frame">
              <div className="jb-head" aria-hidden="true"><img src={johnTalking} alt="" className="on" draggable={false} /></div>
              <div className="jb-words">
                <p className="jb-line" aria-live="polite"><span className="jb-star" aria-hidden="true">*</span>{tip.text}</p>
                <div className="jb-controls">
                  <span className="jb-count">{(((turn % tips.length) + tips.length) % tips.length) + 1}/{tips.length}</span>
                  {tip.action === "resume" && onResume && <button type="button" className="jb-next" onClick={onResume}>Update my résumé</button>}
                  {tips.length > 1 && <button type="button" className="jb-next" onClick={() => setTurn(turn + 1)}>Another tip</button>}
                  <button type="button" className="jb-hide" onClick={() => setTipOpen(false)}>Close</button>
                </div>
              </div>
            </div>
          </section> : <button type="button" className="text-button climb-tip-open" onClick={() => setTipOpen(true)}>Ask Sherpa John for a tip</button>}
          <p className="pw-note">{TIPS_LABEL}</p>
        </div>
      </div>
    </div>
  </section>;
}
