import { useEffect, useState } from "react";
import { RaceLine } from "../guide/RaceLine";
import { flushSync } from "react-dom";
import { GUIDANCE_NOTE } from "../careers/Sources";
import type { Ask, LifeStage, Rating, StudyOption, Trail, TrailsResponse } from "./contract";
import { MilestoneList } from "./MilestoneList";
import { PrintablePlan } from "./PrintablePlan";
import { StepCards } from "./StepCards";
import { TheClimb } from "./TheClimb";
import "./stepcards.css";
import "./printplan.css";
import { carriedOver, costView, formatLoad, formatSavedDate, formatStart, milestonesDone, nextMilestones } from "./model";
import { AskList, PathwayProgress, RatingBadge } from "./parts";
import type { SavedCheckin } from "./storage";
import "./pathways.css";

type Props = {
  /** The destination and the chosen trail, already loaded for this plan. */
  data: TrailsResponse;
  trail: Trail;
  studentName: string;
  study: StudyOption;
  /** "in-state public, living on campus, 2 years of college done". */
  pricedFor: string;
  /** Ticked milestone ids. */
  done: readonly string[];
  onToggle: (id: string) => void;
  /** Saved check-ins for this plan, oldest first. */
  checkins: SavedCheckin[];
  /** Who to ask, from the advice given in this visit. Saved check-ins carry their own. */
  asks: Ask[];
  /** False when the browser would not keep the plan (private window, full disk). */
  saved: boolean;
  onCheckIn: () => void;
  onDoubts: () => void;
  onTrailMap: () => void;
  onAddMore: () => void;
  onHome: () => void;
  /** For the climb: credits finished and life stage, when known, and the way to the résumé screen. */
  credits?: number | null;
  lifeStage?: LifeStage | null;
  onResume?: () => void;
  /** Milestones marked "doesn’t apply to me": passed, like ticked ones, when working out what is next. */
  skipped?: readonly string[];
  onSkip?: (id: string) => void;
  onSwitchTrail?: (id: Rating) => void;
};

/** How long after a check-in its three things count as "last time". */
const RETURN_AFTER_MS = 12 * 60 * 60 * 1000;

const FINISHED_KEY = "careerquest.finished";
function finishedBefore(key: string): boolean {
  try { return (JSON.parse(localStorage.getItem(FINISHED_KEY) ?? "[]") as string[]).includes(key); } catch { return false; }
}
function rememberFinished(key: string) {
  try {
    const seen = JSON.parse(localStorage.getItem(FINISHED_KEY) ?? "[]") as string[];
    if (!seen.includes(key)) localStorage.setItem(FINISHED_KEY, JSON.stringify([...seen, key]));
  } catch { /* a browser that won't keep it shows the finish line again next time */ }
}

function uniqueAsks(items: Ask[]): Ask[] {
  const seen = new Set<string>();
  return items.filter((item) => { const key = `${item.who}|${item.question}`.toLowerCase(); return !seen.has(key) && Boolean(seen.add(key)); });
}

/** What to do next, on one page: three things, every milestone, this term, the trail and its price, and who to ask. */
export function PlanScreen({ data, trail, studentName, study, pricedFor, done, onToggle, checkins, asks, saved, onCheckIn, onDoubts, onTrailMap, onAddMore, onHome, credits = null, lifeStage = null, onResume, skipped = [], onSkip, onSwitchTrail }: Props) {
  const milestones = trail.milestones;
  const passed = skipped.length ? [...done, ...skipped] : done;
  const next = nextMilestones(milestones, passed);
  const last = checkins.length ? checkins[checkins.length - 1] : null;
  const setLastTime = last?.todo ? milestones.filter((item) => last.todo?.includes(item.id)).length : 0;
  const stillOpen = carriedOver(milestones, passed, last?.todo);
  // Straight after a check-in "last time" is now: the reminder is for a later visit, or once something has been ticked.
  const returning = last !== null && (stillOpen.length < setLastTime || Date.now() - Date.parse(last.saved_at) > RETURN_AFTER_MS);
  const carried = returning ? stillOpen : [];
  const ticked = milestonesDone(milestones, done);
  const cost = costView(trail, study);
  const today = formatSavedDate(new Date().toISOString());
  const whoToAsk = uniqueAsks([...asks, ...(last?.ask ?? [])]).slice(0, 8);
  const note = data.about.guidance_note.trim() || GUIDANCE_NOTE;
  const allDone = milestones.length > 0 && next.length === 0;
  // A ticked item leaves this short list, taking keyboard focus with it: hand focus to the list's heading.
  const tickNext = (id: string) => {
    onToggle(id);
    window.setTimeout(() => document.getElementById("pw-next-three")?.focus({ preventScroll: true }), 0);
  };

  // The finish line: shown once, the first time every step on this trail is ticked. It can be crossed again from the plan.
  const finishKey = `${data.occupation.soc}:${trail.id}`;
  const [finishOpen, setFinishOpen] = useState(() => allDone && !finishedBefore(finishKey));
  useEffect(() => { if (allDone && !finishedBefore(finishKey)) setFinishOpen(true); }, [allDone, finishKey]);
  const closeFinish = () => { rememberFinished(finishKey); setFinishOpen(false); };
  const printAfterFinish = () => { closeFinish(); window.setTimeout(() => window.print(), 50); };

  // Printing swaps the screen for a plain checklist sheet. It is built only while printing, so
  // the page never holds its content twice.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const start = () => flushSync(() => setPrinting(true));
    const end = () => setPrinting(false);
    document.body.classList.add("has-print-sheet");
    window.addEventListener("beforeprint", start);
    window.addEventListener("afterprint", end);
    return () => { document.body.classList.remove("has-print-sheet"); window.removeEventListener("beforeprint", start); window.removeEventListener("afterprint", end); };
  }, []);

  return <main id="main" className="paths-page pw-page pw-plan">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 4 · My plan</p><h1 tabIndex={-1}>{studentName ? `${studentName}’s plan.` : "My plan."}</h1>
        <p>Toward <strong>{data.occupation.title}</strong> by the <RatingBadge rating={trail.rating} compact /> trail. <span className="pw-print-only">Printed {today}.</span></p></div>
      <PathwayProgress current="plan" />
    </div>
    {!saved && <p className="pw-error pw-no-print" role="status">This browser isn’t keeping your plan (a private window does this). Print it before you close the tab.</p>}

    <TheClimb trail={trail} career={data.occupation.title} done={done} onToggle={onToggle} checkins={checkins} credits={credits} lifeStage={lifeStage} onCheckIn={onCheckIn} onResume={onResume}
      skipped={skipped} onSkip={onSkip} trails={data.trails} study={study} onSwitchTrail={onSwitchTrail} />

    <section className="pw-panel pw-next" aria-labelledby="pw-next-three">
      <h2 id="pw-next-three" tabIndex={-1}>Before your next check-in{next.length === 0 ? "" : `: ${next.length === 1 ? "one thing" : next.length === 2 ? "two things" : "three things"}`}</h2>
      {last && returning && setLastTime > 0 && <p className="pw-carried" role="status">
        At your {last.term} check-in you set out {setLastTime === 1 ? "one thing" : `${setLastTime} things`}:{" "}
        {stillOpen.length === 0 ? "all done." : `${setLastTime - stillOpen.length} done, ${stillOpen.length} still open. ${stillOpen.length === 1 ? "It is" : "They are"} marked “from last time” below.`}
      </p>}
      {next.length > 0 && <p className="pw-note pw-no-print">Turn a card over, then tick it when it’s done.</p>}
      {next.length > 0 && <StepCards idPrefix="pw-next" milestones={next} done={done} onToggle={tickNext} carried={carried.map((item) => item.id)} route={milestones.map((item) => item.id)} />}
      {allDone && <div className="pw-finish-flag pw-no-print">
        <p>Every step on this trail is ticked. You crossed the finish line.</p>
        <button type="button" onClick={() => setFinishOpen(true)}>See the finish line</button>
      </div>}
      {milestones.length === 0 && <p>No step-by-step milestones for this trail yet. Start with this term’s check-in.</p>}
      <div className="pw-inline-actions pw-no-print">
        <button type="button" className="primary-button" onClick={onCheckIn}>Start this term’s check-in <span aria-hidden="true">→</span></button>
        <button type="button" className="text-button" onClick={onDoubts}>I’m having doubts</button>
      </div>
    </section>

    {/* The plan at a glance: three numbers. Everything else is folded away below until asked for. */}
    <dl className="pw-glance">
      <div><dt>Milestones</dt><dd>{milestones.length > 0 ? `${ticked} of ${milestones.length} done` : "None yet"}</dd></div>
      <div><dt>First paycheck in the field</dt><dd>{formatStart(trail.years_to_start)}</dd></div>
      <div><dt>Tuition and fees</dt><dd>{cost ? cost.tuition : "No figure"}{cost?.estimate && cost.tuition !== "None counted" && <small> estimate</small>}</dd></div>
    </dl>

    <div className="pw-folds">
      {milestones.length > 0 && <details className="pw-fold" aria-labelledby="pw-all-title">
        <summary><h2 id="pw-all-title">See every step as a list</h2><span>{ticked} of {milestones.length} ticked</span></summary>
        <MilestoneList idPrefix="pw-all" milestones={milestones} done={done} onToggle={onToggle} carried={carried.map((item) => item.id)} skipped={skipped} />
        <p className="pw-guidance">{note} Confirm dates, scores and fees with the school, testing body or state board.</p>
      </details>}

      <details className="pw-fold" aria-labelledby="pw-term-plan">
        <summary><h2 id="pw-term-plan">This term</h2><span>{last ? `${last.term} check-in, ${last.schedule.length ? `${last.schedule.length} classes` : "no class schedule"}` : "No check-in yet"}</span></summary>
        {last && last.schedule.length > 0 ? <>
          <p><strong>{last.term}</strong> · saved {formatSavedDate(last.saved_at)} · usual load {formatLoad(last.load_credits, last.load_unit ?? "credits")}</p>
          <ol className="pw-plan-schedule">{last.schedule.map((item, index) => <li key={index}>{item}</li>)}</ol>
          <p className="pw-note">A suggestion, not a registration. Confirm it with your {last.load_unit === "classes" ? "school counsellor" : "advisor"} first.</p>
        </> : last ? <p><strong>{last.term}</strong> check-in saved {formatSavedDate(last.saved_at)}, with no class schedule.</p>
          : <p>Bring this term’s classes to a check-in and the suggested schedule appears here.</p>}
      </details>

      <details className="pw-fold" aria-labelledby="pw-price-title">
        <summary><h2 id="pw-price-title">The trail and its price</h2><span><RatingBadge rating={trail.rating} compact /> {trail.name}</span></summary>
        <dl className="pw-plan-facts">
          <div><dt>First paycheck in the field</dt><dd>{formatStart(trail.years_to_start)}{trail.years_to_full_pay ? `; full pay ${formatStart(trail.years_to_full_pay).toLowerCase()}` : ""}</dd></div>
          <div><dt>Tuition and fees</dt><dd>{cost ? cost.tuition : "No figure"}{cost?.estimate && cost.tuition !== "None counted" && <small> estimate</small>}</dd></div>
          <div><dt>Living costs</dt><dd>{cost ? cost.living : "No figure"}{cost?.estimate && cost.living !== "Not counted" && <small> estimate</small>}</dd></div>
        </dl>
        <p className="pw-note">Priced for: {pricedFor}. Sticker prices, before aid: each school’s net price calculator is closer.</p>
        {data.sources.map((source) => <p className="cq-market-source" key={source.name}>{source.attribution}</p>)}
        <button type="button" className="pw-link pw-no-print" onClick={onTrailMap}>Change the trail or the pricing on the trail map</button>
      </details>

      <details className="pw-fold" aria-labelledby="pw-ask-title">
        <summary><h2 id="pw-ask-title">Who to ask</h2><span>{whoToAsk.length > 0 ? `${whoToAsk.length} question${whoToAsk.length === 1 ? "" : "s"} for the right office` : "Your school counsellor or advisor, to start"}</span></summary>
        {whoToAsk.length > 0 ? <AskList items={whoToAsk} />
          : <p>Start with your school counsellor or academic advisor. Your check-in adds questions here.</p>}
        <p className="pw-note">We can’t see your school’s rules, grades or aid. These people can.</p>
      </details>
    </div>

    <div className="quest-footer pw-footer pw-no-print">
      <button className="text-button" type="button" onClick={onHome}>← Home and saved plans</button>
      <div>
        <button className="pw-link" type="button" onClick={onAddMore}>Add more about me</button>
        <button className="text-button" type="button" onClick={() => window.print()}>Print my plan</button>
      </div>
    </div>
    {finishOpen && <RaceLine kind="finish" career={data.occupation.title} trail={trail.name}
      recap={[
        { label: "Steps done", value: `${ticked} of ${milestones.length}` },
        { label: "Check-ins", value: String(checkins.length) },
        { label: "Finished", value: today },
      ]}
      onCross={closeFinish} onClose={closeFinish} onHome={() => { rememberFinished(finishKey); onHome(); }} onPrint={printAfterFinish} />}
    {printing && <PrintablePlan studentName={studentName} career={data.occupation.title} trail={trail} milestones={milestones}
      firstPaycheck={`${formatStart(trail.years_to_start)}${trail.years_to_full_pay ? `; full pay ${formatStart(trail.years_to_full_pay).toLowerCase()}` : ""}`}
      tuition={cost ? `${cost.tuition}${cost.estimate && cost.tuition !== "None counted" ? " (estimate)" : ""}` : "No figure"}
      living={cost ? `${cost.living}${cost.estimate && cost.living !== "Not counted" ? " (estimate)" : ""}` : "No figure"}
      pricedFor={pricedFor} last={last} whoToAsk={whoToAsk} note={note} today={today} />}
  </main>;
}
