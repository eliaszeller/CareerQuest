import { useEffect } from "react";
import { MarketPanel } from "../careers/MarketPanel";
import { AdvisorTake } from "./AdvisorTake";
import type { AdvisorPreference, DestinationCard, LifeStage, Rating, StudyOption, Trail, TrailsRequest, TrailsResponse } from "./contract";
import { useDebounced, useTrails } from "./hooks";
import { availableStudy, clampYears, costView, educationNote, medianPay, RATINGS, STUDY_OPTIONS } from "./model";
import { PathwayProgress, Problem, RatingBadge, Waiting } from "./parts";
import { PayLadder } from "./PayLadder";
import { SkiHill } from "./SkiHill";
import { TrailCard } from "./TrailCard";
import "./pathways.css";

type Props = {
  soc: string;
  title: string;
  lifeStage: LifeStage;
  skills: string[];
  goal: string;
  priorities: string[];
  targetSalary?: number;
  study: StudyOption;
  yearsCompleted: number;
  selectedTrail: Rating | null;
  /** What the advisor's take should lean toward. Null until the student picks. */
  preference: AdvisorPreference | null;
  onPreference: (preference: AdvisorPreference) => void;
  cached: TrailsResponse | null;
  onLoaded: (data: TrailsResponse) => void;
  onStudy: (study: StudyOption) => void;
  onYears: (years: number) => void;
  onSelectTrail: (rating: Rating) => void;
  onSwitchDestination: (card: DestinationCard) => void;
  onBack: () => void;
  onContinue: (trail: Trail) => void;
  onSimulation: (trail: Trail) => void;
};

const ORDER: readonly Rating[] = ["green", "blue", "black"];

export function TrailMapScreen(props: Props) {
  const { soc, title, lifeStage, skills, goal, priorities, targetSalary, study, yearsCompleted, selectedTrail, cached } = props;
  const years = useDebounced(yearsCompleted, 300);
  const request: TrailsRequest = { soc, life_stage: lifeStage, college_years_completed: years };
  if (targetSalary !== undefined) request.target_salary = targetSalary;
  const state = useTrails(request, cached, props.onLoaded);
  const data = state.data;
  const trails = data ? [...data.trails].sort((a, b) => ORDER.indexOf(a.rating) - ORDER.indexOf(b.rating)) : [];
  const chosen = trails.find((trail) => trail.id === selectedTrail) ?? null;
  const offered = new Set(trails.flatMap((trail) => trail.costs.map((cost) => cost.study)));
  const activeStudy = availableStudy(trails, study);
  const { onStudy } = props;
  // If this job has no price for the chosen study option, move to one it does have.
  useEffect(() => { if (activeStudy !== study) onStudy(activeStudy); }, [activeStudy, study, onStudy]);

  const studyLabel = STUDY_OPTIONS.find((option) => option.id === activeStudy)?.label ?? "";
  const chosenCost = chosen ? costView(chosen, activeStudy) : null;
  const name = data?.occupation.title ?? title;

  return <main id="main" className="paths-page pw-page">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 3 · Trail map</p><h1 tabIndex={-1}>Trails to the summit.</h1>
        <p>Every trail below ends at <strong>{name}</strong>. Compare the pace, the time and the cost, then choose one.</p></div>
      <PathwayProgress current="trails" />
    </div>

    {state.error && <Problem error={state.error} doing="mapping the trails" onRetry={state.retry} onPickAnother={props.onBack} />}
    {state.status === "loading" && !data && <Waiting load={state}>Mapping the trails to {title}…</Waiting>}

    <SkiHill title={name} ratings={trails.map((trail) => trail.rating)} selected={chosen ? chosen.rating : null} />

    <section className="pw-legend" aria-label="What the trail ratings mean">
      <ul>{ORDER.map((rating) => <li key={rating}><RatingBadge rating={rating} /> <span>{RATINGS[rating].pace}</span></li>)}</ul>
      <p><strong>Green isn’t worse. It’s a gentler pace.</strong> A rating describes pace and how competitive entry is, nothing else. Cost and time have their own lines on every trail.</p>
    </section>

    <section className="pw-panel pw-trail-controls" aria-label="Adjust the trails to you">
      <div className="pw-stepper">
        <span id="pw-years-label">Years of college completed</span>
        <div role="group" aria-labelledby="pw-years-label">
          <button type="button" aria-label="One year fewer" disabled={yearsCompleted <= 0} onClick={() => props.onYears(clampYears(yearsCompleted - 1))}>−</button>
          <output aria-live="polite">{yearsCompleted}</output>
          <button type="button" aria-label="One year more" disabled={yearsCompleted >= 8} onClick={() => props.onYears(clampYears(yearsCompleted + 1))}>+</button>
        </div>
        <small>Finished years come off the trails. 4 or more means a bachelor’s is done.</small>
      </div>
      <fieldset className="pw-study">
        <legend>Where you study</legend>
        <div className="pw-study-options">
          {STUDY_OPTIONS.map((option) => <label key={option.id} className={activeStudy === option.id ? "selected" : ""}>
            <input type="radio" name="pw-study" value={option.id} checked={activeStudy === option.id} disabled={offered.size > 0 && !offered.has(option.id)} onChange={() => props.onStudy(option.id)} />
            <span><strong>{option.label}</strong><small>{option.hint}</small></span>
          </label>)}
        </div>
        <small>This changes the price of each trail, not its rating. Prices are published sticker prices before financial aid.</small>
      </fieldset>
    </section>


    {data && <>
      <section className="pw-summit" aria-label="About this career">
        <div><small>Typical entry</small><strong>{educationNote(data.occupation)}</strong></div>
        <div><small>Median pay</small><strong>{medianPay(data.occupation.pay)}</strong></div>
        <div><small>Outlook</small><strong>{data.occupation.outlook ? data.occupation.outlook.label : "Not available"}</strong></div>
      </section>

      <section aria-labelledby="pw-trails-title" aria-busy={state.status === "loading"}>
        <h2 id="pw-trails-title" className="pw-section-title">{trails.length === 1 ? "One trail to compare" : `${trails.length} trails to compare`} <small>priced for: {studyLabel.toLowerCase()}</small></h2>
        <div className={`pw-trails pw-trails-${Math.min(3, Math.max(1, trails.length))}`}>
          {trails.map((trail) => <TrailCard key={trail.id} trail={trail} study={activeStudy} selected={chosen?.id === trail.id} onSelect={() => props.onSelectTrail(trail.id)} />)}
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

      <AdvisorTake trails={trails} selected={chosen ? chosen.id : null} onRecommend={(trail) => props.onSelectTrail(trail.id)} preference={props.preference} onPreference={props.onPreference}
        request={{ soc, life_stage: lifeStage, college_years_completed: years, ...(targetSalary !== undefined ? { target_salary: targetSalary } : {}), study: activeStudy, priorities, skills }} />
    </>}

    <MarketPanel role={title} skills={skills} goal={goal || undefined} />

    {data && <section className="pw-assumptions" aria-labelledby="pw-assumptions-title">
      <h2 id="pw-assumptions-title">Assumptions and sources</h2>
      <ul>
        {data.assumptions.map((item, index) => <li key={index}>{item}</li>)}
        <li>Prices are sticker prices before grants, scholarships and loans. Each school’s net price calculator gives a closer figure for you.</li>
      </ul>
      {data.sources.map((source) => <p className="cq-market-source" key={source.name}>{source.attribution}</p>)}
    </section>}

    <div className="quest-footer pw-footer">
      <button className="text-button" type="button" onClick={props.onBack}>← Back to destinations</button>
      <div>
        <button className="pw-link" type="button" disabled={!chosen} onClick={() => { if (chosen) props.onSimulation(chosen); }}>Try the optional simulation</button>
        <button className="primary-button" type="button" disabled={!chosen} onClick={() => { if (chosen) props.onContinue(chosen); }}>
          {chosen ? "Continue to semester check-in →" : "Choose a trail to continue"}
        </button>
      </div>
    </div>
    {chosen && <p className="pw-save-note">Continuing saves this plan in this browser only, so you can come back next semester. Nothing is stored on a server.</p>}
  </main>;
}
