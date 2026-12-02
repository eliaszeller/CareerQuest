import { GUIDANCE_NOTE } from "../careers/Sources";
import type { Ask, StudyOption, Trail, TrailsResponse } from "./contract";
import { MilestoneList } from "./MilestoneList";
import { StepCards } from "./StepCards";
import "./stepcards.css";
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
};

/** How long after a check-in its three things count as "last time". */
const RETURN_AFTER_MS = 12 * 60 * 60 * 1000;

function uniqueAsks(items: Ask[]): Ask[] {
  const seen = new Set<string>();
  return items.filter((item) => { const key = `${item.who}|${item.question}`.toLowerCase(); return !seen.has(key) && Boolean(seen.add(key)); });
}

/** What to do next, on one page: three things, every milestone, this term, the trail and its price, and who to ask. */
export function PlanScreen({ data, trail, studentName, study, pricedFor, done, onToggle, checkins, asks, saved, onCheckIn, onDoubts, onTrailMap, onAddMore, onHome }: Props) {
  const milestones = trail.milestones;
  const next = nextMilestones(milestones, done);
  const last = checkins.length ? checkins[checkins.length - 1] : null;
  const setLastTime = last?.todo ? milestones.filter((item) => last.todo?.includes(item.id)).length : 0;
  const stillOpen = carriedOver(milestones, done, last?.todo);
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

  return <main id="main" className="paths-page pw-page pw-plan">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 4 · My plan</p><h1 tabIndex={-1}>{studentName ? `${studentName}’s plan.` : "My plan."}</h1>
        <p>Toward <strong>{data.occupation.title}</strong> by the <RatingBadge rating={trail.rating} compact /> trail ({trail.name}). <span className="pw-print-only">Printed {today}.</span></p></div>
      <PathwayProgress current="plan" />
    </div>
    {!saved && <p className="pw-error pw-no-print" role="status">This browser isn’t keeping your plan (a private window does this). Print it before you close the tab.</p>}

    <section className="pw-panel pw-next" aria-labelledby="pw-next-three">
      <h2 id="pw-next-three" tabIndex={-1}>Before your next check-in{next.length === 0 ? "" : `: ${next.length === 1 ? "one thing" : next.length === 2 ? "two things" : "three things"}`}</h2>
      {last && returning && setLastTime > 0 && <p className="pw-carried" role="status">
        At your {last.term} check-in you set out {setLastTime === 1 ? "one thing" : `${setLastTime} things`}:{" "}
        {stillOpen.length === 0 ? "all done." : `${setLastTime - stillOpen.length} done, ${stillOpen.length} still open. ${stillOpen.length === 1 ? "It is" : "They are"} marked “from last time” below.`}
      </p>}
      {next.length > 0 && <p className="pw-note pw-no-print">Turn over each John Business card to see your next step. Tick it when it’s done and the next card is dealt.</p>}
      {next.length > 0 && <StepCards idPrefix="pw-next" milestones={next} done={done} onToggle={tickNext} carried={carried.map((item) => item.id)} />}
      {allDone && <p className="pw-saved">Every milestone on this trail is ticked. Start a check-in to plan the term ahead, or look again at the trail map.</p>}
      {milestones.length === 0 && <p>We don’t have step-by-step milestones for this trail yet. Start with this term’s check-in, and use the stages on your trail map as the outline.</p>}
      <div className="pw-inline-actions pw-no-print">
        <button type="button" className="primary-button" onClick={onCheckIn}>Start this term’s check-in <span aria-hidden="true">→</span></button>
        <button type="button" className="text-button" onClick={onDoubts}>I’m having doubts</button>
      </div>
    </section>

    <div className="pw-plan-grid">
      {milestones.length > 0 && <section className="pw-panel pw-plan-all" aria-labelledby="pw-all-title">
        <div className="pw-panel-head"><h2 id="pw-all-title">Every milestone on this trail</h2><span role="status">{ticked} of {milestones.length} done</span></div>
        <MilestoneList idPrefix="pw-all" milestones={milestones} done={done} onToggle={onToggle} carried={carried.map((item) => item.id)} />
        <p className="pw-guidance">{note} Dates, scores and fees are set by schools, testing bodies and state boards: confirm each one with them.</p>
      </section>}

      <div className="pw-plan-side">
        <section className="pw-panel" aria-labelledby="pw-term-plan">
          <h2 id="pw-term-plan">This term</h2>
          {last && last.schedule.length > 0 ? <>
            <p><strong>{last.term}</strong> · saved {formatSavedDate(last.saved_at)} · usual load {formatLoad(last.load_credits, last.load_unit ?? "credits")}</p>
            <ol className="pw-plan-schedule">{last.schedule.map((item, index) => <li key={index}>{item}</li>)}</ol>
            <p className="pw-note">A suggested schedule, not a registration. Confirm it with your {last.load_unit === "classes" ? "school counsellor" : "advisor"} first.</p>
          </> : last ? <p><strong>{last.term}</strong> check-in saved {formatSavedDate(last.saved_at)}, with no class schedule.</p>
            : <p>No check-in yet. Bring this term’s classes to a check-in and the suggested schedule appears here.</p>}
        </section>

        <section className="pw-panel" aria-labelledby="pw-price-title">
          <h2 id="pw-price-title">The trail and its price</h2>
          <p><RatingBadge rating={trail.rating} /> <strong>{trail.name}</strong></p>
          <dl className="pw-plan-facts">
            <div><dt>First paycheck in the field</dt><dd>{formatStart(trail.years_to_start)}{trail.years_to_full_pay ? `; full pay ${formatStart(trail.years_to_full_pay).toLowerCase()}` : ""}</dd></div>
            <div><dt>Tuition and fees</dt><dd>{cost ? cost.tuition : "No figure"}{cost?.estimate && cost.tuition !== "None counted" && <small> estimate</small>}</dd></div>
            <div><dt>Living costs</dt><dd>{cost ? cost.living : "No figure"}{cost?.estimate && cost.living !== "Not counted" && <small> estimate</small>}</dd></div>
          </dl>
          <p className="pw-note">Priced for: {pricedFor}. Sticker prices before grants, scholarships and loans: each school’s net price calculator gives a closer figure for you.</p>
          {data.sources.map((source) => <p className="cq-market-source" key={source.name}>{source.attribution}</p>)}
          <button type="button" className="pw-link pw-no-print" onClick={onTrailMap}>Change the trail or the pricing on the trail map</button>
        </section>

        <section className="pw-panel" aria-labelledby="pw-ask-title">
          <h2 id="pw-ask-title">Who to ask</h2>
          {whoToAsk.length > 0 ? <AskList items={whoToAsk} />
            : <p>Your check-in adds questions here, each with the right office to take it to. Until then, start with your school counsellor or academic advisor: they can see your records, and we can’t.</p>}
          <p className="pw-note">We can’t see your school’s rules, your grades or your financial aid. These are the people who can.</p>
        </section>
      </div>
    </div>

    <div className="quest-footer pw-footer pw-no-print">
      <button className="text-button" type="button" onClick={onHome}>← Home and saved plans</button>
      <div>
        <button className="pw-link" type="button" onClick={onAddMore}>Add more about me</button>
        <button className="text-button" type="button" onClick={() => window.print()}>Print my plan</button>
      </div>
    </div>
    <p className="pw-print-only pw-note">CareerQuest: educational guidance, not a guarantee. Pay is the national figure for everyone in the job. Prices are published sticker prices before financial aid.</p>
  </main>;
}
