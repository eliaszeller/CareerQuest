import { useEffect, useRef, useState } from "react";
import { AboutJob } from "./AboutJob";
import { AdvisorTake } from "./AdvisorTake";
import type { AdvisorPreference, AdvisorRequest, DestinationCard, Grade, LifeStage, Living, Rating, StudyOption, Trail, TrailsRequest, TrailsResponse } from "./contract";
import { useDebounced, useTrails } from "./hooks";
import { availableStudy, costView, educationNote, medianPay, orderTrails, pricedFor, RATINGS, STUDY_OPTIONS } from "./model";
import { Fold, PathwayProgress, Problem, RatingBadge, Waiting } from "./parts";
import { PayLadder } from "./PayLadder";
import { SkiHill } from "./SkiHill";
import { TrailCard } from "./TrailCard";
import { TrailControls, type ProgressChoice } from "./TrailControls";
import "./pathways.css";

type Props = {
  soc: string;
  title: string;
  lifeStage: LifeStage;
  grade: Grade | null;
  skills: string[];
  goal: string;
  targetSalary?: number;
  study: StudyOption;
  living: Living;
  customTuition: number | null;
  yearsCompleted: number;
  /** Credits completed, when the student gave them. */
  credits: number | null;
  selectedTrail: Rating | null;
  /** What the advisor's take should lean toward. Null until the student picks. */
  preference: AdvisorPreference | null;
  onPreference: (preference: AdvisorPreference) => void;
  cached: TrailsResponse | null;
  onLoaded: (data: TrailsResponse) => void;
  onStudy: (study: StudyOption) => void;
  onLiving: (living: Living) => void;
  onCustomTuition: (tuition: number | null) => void;
  onProgress: (choice: ProgressChoice) => void;
  onGrade: (grade: Grade) => void;
  onSelectTrail: (rating: Rating) => void;
  onSwitchDestination: (card: DestinationCard) => void;
  onBack: () => void;
  onContinue: (trail: Trail) => void;
  /** Set when a plan for this career is already saved: a way straight back to it. */
  onPlan: (() => void) | null;
};

const ORDER: readonly Rating[] = ["green", "blue", "black"];

export function TrailMapScreen(props: Props) {
  const { soc, title, lifeStage, grade, skills, goal, targetSalary, study, living, customTuition, yearsCompleted, credits, selectedTrail, cached, onStudy } = props;
  const [changing, setChanging] = useState(false);
  const years = useDebounced(yearsCompleted, 300);
  const tuition = useDebounced(customTuition, 500);
  const request: TrailsRequest = { soc, life_stage: lifeStage, college_years_completed: years, living };
  if (targetSalary !== undefined) request.target_salary = targetSalary;
  if (tuition !== null) request.custom_tuition = tuition;
  if (grade !== null) request.grade = grade;
  const state = useTrails(request, cached, props.onLoaded);
  const data = state.data;
  const trails = data ? orderTrails(data.trails) : [];
  const chosen = trails.find((trail) => trail.id === selectedTrail) ?? null;
  const offered = new Set(trails.flatMap((trail) => trail.costs.map((cost) => cost.study)));
  const activeStudy = availableStudy(trails, study);
  const settled = state.status === "ready" && tuition === customTuition;
  // If this job has no price for the chosen study option, move to one it does have.
  useEffect(() => { if (settled && activeStudy !== study) onStudy(activeStudy); }, [settled, activeStudy, study, onStudy]);
  // A tuition the student has just typed is the price they want to see, once the server has it.
  const wantsOwnSchool = useRef(false);
  const hasOwnSchool = offered.has("my_school");
  useEffect(() => {
    if (!wantsOwnSchool.current || !settled || !hasOwnSchool) return;
    wantsOwnSchool.current = false;
    onStudy("my_school");
  }, [settled, hasOwnSchool, onStudy]);
  const changeTuition = (value: number | null) => { wantsOwnSchool.current = value !== null; props.onCustomTuition(value); };

  const studyLabel = STUDY_OPTIONS.find((option) => option.id === activeStudy)?.label ?? "";
  const chosenCost = chosen ? costView(chosen, activeStudy) : null;
  const name = data?.occupation.title ?? title;
  const summary = pricedFor({ study: activeStudy, living, lifeStage, grade, years: yearsCompleted, credits, customTuition });
  const advisor: Omit<AdvisorRequest, "preference"> = { soc, life_stage: lifeStage, college_years_completed: years, study: activeStudy, living, priorities: [], skills };
  if (targetSalary !== undefined) advisor.target_salary = targetSalary;
  if (tuition !== null) advisor.custom_tuition = tuition;
  if (grade !== null && lifeStage === "high_school") advisor.grade = grade;

  return <main id="main" className="paths-page pw-page pw-trailmap">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 2 · Trail map</p><h1 tabIndex={-1}>Trails to the summit.</h1>
        <p>Every trail below ends at <strong>{name}</strong>. Compare the pace, the time and the price, then choose one.</p></div>
      <PathwayProgress current="trails" />
    </div>

    {state.error && <Problem error={state.error} doing="mapping the trails" onRetry={state.retry} onPickAnother={props.onBack} />}
    {state.status === "loading" && !data && <Waiting load={state}>Mapping the trails to {title}…</Waiting>}

    <SkiHill title={name} ratings={trails.map((trail) => trail.rating)} selected={chosen ? chosen.rating : null}>
      <ul className="pw-legend">{ORDER.map((rating) => <li key={rating}><RatingBadge rating={rating} /> <span>{RATINGS[rating].short}</span></li>)}</ul>
      <p>A rating is about pace and how competitive entry is, nothing else. <strong>Green isn’t worse. It’s a gentler pace.</strong></p>
    </SkiHill>

    {data && <>
      <p className="pw-priced"><span>Priced for:</span> <strong>{summary}</strong>
        <button type="button" className="pw-link" aria-expanded={changing} aria-controls="pw-controls" onClick={() => setChanging(!changing)}>{changing ? "Done" : "Change"}</button></p>
      {changing && <TrailControls id="pw-controls" lifeStage={lifeStage} grade={grade} onGrade={props.onGrade} years={yearsCompleted} credits={credits} onProgress={props.onProgress}
        study={activeStudy} offered={offered} onStudy={onStudy} living={living} onLiving={props.onLiving} customTuition={customTuition} onCustomTuition={changeTuition} />}

      <section aria-labelledby="pw-trails-title" aria-busy={state.status === "loading"}>
        <h2 id="pw-trails-title" className="pw-section-title">{trails.length === 1 ? "One trail to this job" : `${trails.length} trails to compare`}</h2>
        <div className={`pw-trails pw-trails-${Math.min(3, Math.max(1, trails.length))}`}>
          {trails.map((trail) => <TrailCard key={trail.id} trail={trail} trails={trails} study={activeStudy} selected={chosen?.id === trail.id} onSelect={() => props.onSelectTrail(trail.id)} />)}
        </div>
      </section>

      <PayLadder title={data.occupation.title} pay={data.occupation.pay} targetSalary={targetSalary} salaryCheck={data.occupation.salary_check}
        cost={chosen && chosenCost ? { trail: chosen.name, study: studyLabel, total: chosenCost.total, estimate: chosenCost.estimate } : null} />

      {data.higher_runs.length > 0 && <section className="pw-panel pw-higher" aria-labelledby="pw-higher-title">
        <div className="pw-panel-head"><h2 id="pw-higher-title">Higher runs nearby</h2></div>
        <p>Your target is near the top of what this job pays. These related careers have a median that meets it. Choosing one swaps the summit.</p>
        <ul>{data.higher_runs.map((card) => <li key={card.soc}>
          <div><strong>{card.title}</strong><span>{educationNote(card)} · median {medianPay(card.pay)}</span></div>
          <button type="button" className="text-button" onClick={() => props.onSwitchDestination(card)}>Switch to {card.title}</button>
        </li>)}</ul>
      </section>}

      <AdvisorTake trails={trails} selected={chosen ? chosen.id : null} onRecommend={(trail) => props.onSelectTrail(trail.id)} preference={props.preference} onPreference={props.onPreference} request={advisor} />

      <Fold id="pw-about" title="About this job" hint="A typical week, majors that lead here, how your skills match, and a parallel plan">
        <AboutJob occupation={data.occupation} about={data.about} skills={skills} goal={goal} onSwitch={props.onSwitchDestination} />
      </Fold>
      <Fold id="pw-sources" title="Assumptions and sources" hint="What these trails and prices rest on">
        <div className="pw-assumptions">
          <ul>
            {data.assumptions.map((item, index) => <li key={index}>{item}</li>)}
            <li>Prices are sticker prices before grants, scholarships and loans. Each school’s net price calculator gives a closer figure for you.</li>
          </ul>
          {data.sources.map((source) => <p className="cq-market-source" key={source.name}>{source.attribution}</p>)}
        </div>
      </Fold>
    </>}

    <div className="quest-footer pw-footer">
      <button className="text-button" type="button" onClick={props.onBack}>← Back to destinations</button>
      <div>
        {props.onPlan && <button className="text-button" type="button" onClick={props.onPlan}>My plan</button>}
        <button className="primary-button" type="button" disabled={!chosen} onClick={() => { if (chosen) props.onContinue(chosen); }}>
          {chosen ? "Continue to this term’s check-in →" : "Choose a trail to continue"}
        </button>
      </div>
    </div>
    {chosen && <p className="pw-save-note">Continuing saves this plan in this browser only, so you can come back next term. Nothing is stored on a server.</p>}
  </main>;
}
