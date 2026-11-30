import type { CheckinSession } from "./CheckInScreen";
import type { LifeStage, Rating, StudyOption, TrailsRequest, TrailsResponse } from "./contract";
import { useTrails } from "./hooks";
import {
  clampLoad, costView, courseName, creditTotal, educationNote, formatK, formatSavedDate, formatStart, payLadder, paySource,
  RATINGS, STUDY_OPTIONS, VERDICTS,
} from "./model";
import { DataNotBuilt, RatingBadge } from "./parts";
import type { SavedCheckin } from "./storage";
import { GENERIC_LABEL, StageList } from "./TrailCard";
import "./pathways.css";

type Props = {
  soc: string;
  title: string;
  studentName: string;
  lifeStage: LifeStage;
  yearsCompleted: number;
  targetSalary?: number;
  study: StudyOption;
  trailId: Rating;
  cached: TrailsResponse | null;
  onLoaded: (data: TrailsResponse) => void;
  session: CheckinSession;
  /** The most recent saved check-in, used when nothing has been run in this visit. */
  lastSaved: SavedCheckin | null;
  onBack: () => void;
};

type TermView = { term: string; load: number; picks: Array<{ title: string; verdict: string; reason: string }>; schedule: string[]; credits: number | null; questions: string[]; cautions: string[] };

function termView(session: CheckinSession, lastSaved: SavedCheckin | null): TermView | null {
  if (session.advice) {
    const advice = session.advice;
    const courses = session.advisedCourses;
    const name = (id: string) => { const course = courses.find((item) => item.id === id); return course ? courseName(course) : null; };
    const picks: TermView["picks"] = [];
    for (const pick of advice.picks) {
      const title = name(pick.id);
      if (title) picks.push({ title, verdict: VERDICTS[pick.verdict].label, reason: pick.reason });
    }
    return {
      term: session.term.trim() || "This term", load: clampLoad(session.loadCredits), picks,
      schedule: advice.schedule.ids.map(name).filter((title): title is string => title !== null),
      credits: typeof advice.schedule.credits === "number" ? advice.schedule.credits : creditTotal(courses, advice.schedule.ids),
      questions: advice.advisor_questions, cautions: advice.cautions,
    };
  }
  if (!lastSaved) return null;
  return {
    term: lastSaved.term, load: lastSaved.load_credits, credits: null, questions: [], cautions: [], schedule: lastSaved.schedule,
    picks: lastSaved.picks.map((pick) => ({ title: pick.title, verdict: VERDICTS[pick.verdict].label, reason: "" })),
  };
}

/** One printable page to take to a school advisor. */
export function AdvisorSheet({ soc, title, studentName, lifeStage, yearsCompleted, targetSalary, study, trailId, cached, onLoaded, session, lastSaved, onBack }: Props) {
  const request: TrailsRequest = { soc, life_stage: lifeStage, college_years_completed: yearsCompleted };
  if (targetSalary !== undefined) request.target_salary = targetSalary;
  const state = useTrails(request, cached, onLoaded);
  const data = state.data;
  const trail = data ? data.trails.find((item) => item.id === trailId) ?? data.trails[0] ?? null : null;
  const cost = trail ? costView(trail, study) : null;
  const studyLabel = STUDY_OPTIONS.find((option) => option.id === study)?.label ?? "";
  const ladder = payLadder(data ? data.occupation.pay : null, targetSalary);
  const term = termView(session, lastSaved);
  const today = formatSavedDate(new Date().toISOString());

  return <main id="main" className="pw-sheet-page">
    <div className="pw-sheet-actions pw-no-print">
      <button className="back-button" type="button" onClick={onBack}>← Back to check-in</button>
      <button className="primary-button" type="button" onClick={() => window.print()}>Print this sheet</button>
    </div>
    <article className="pw-sheet">
      <header>
        <p className="kicker">CareerQuest · Advisor sheet</p>
        <h1>Take this to your advisor.</h1>
        <p>{studentName ? `${studentName} · ` : ""}{today}. A starting point for the conversation, not a decision. Numbers are national figures and published sticker prices.</p>
      </header>

      {state.status === "unavailable" && <DataNotBuilt />}
      {state.status === "error" && <p className="pw-state" role="alert">We couldn’t load the trail details. Your check-in below is still complete.</p>}
      {state.status === "loading" && !data && <p className="pw-state" role="status">Loading your trail…</p>}

      <section aria-labelledby="pw-sheet-destination">
        <h2 id="pw-sheet-destination">Destination</h2>
        <p className="pw-sheet-lead">{data ? data.occupation.title : title}</p>
        {data && <dl className="pw-sheet-facts">
          <div><dt>Typical entry</dt><dd>{educationNote(data.occupation)}</dd></div>
          <div><dt>Outlook</dt><dd>{data.occupation.outlook ? data.occupation.outlook.label : "Not available"}</dd></div>
          {targetSalary !== undefined && <div><dt>My pay target</dt><dd>{data.occupation.salary_check ? data.occupation.salary_check.note : formatK(targetSalary)}</dd></div>}
        </dl>}
      </section>

      {trail && <section aria-labelledby="pw-sheet-trail">
        <h2 id="pw-sheet-trail">My trail</h2>
        <p className="pw-sheet-lead"><RatingBadge rating={trail.rating} /> {trail.name}</p>
        <p>{trail.generic ? `${RATINGS[trail.rating].pace} ` : ""}First paycheck in the field: {formatStart(trail.years_to_start).toLowerCase()}. {trail.workload}</p>
        {trail.generic && <p className="pw-generic">{GENERIC_LABEL}</p>}
        <StageList trail={trail} />
      </section>}

      {trail && <section aria-labelledby="pw-sheet-cost">
        <h2 id="pw-sheet-cost">Cost</h2>
        {cost ? <>
          <dl className="pw-sheet-facts">
            <div><dt>Where I’d study</dt><dd>{studyLabel}</dd></div>
            <div><dt>Tuition and fees</dt><dd>{cost.tuition}{cost.estimate ? " (estimate)" : ""}</dd></div>
            <div><dt>Living costs</dt><dd>{cost.living}{cost.estimate && cost.living !== "Not counted" ? " (estimate)" : ""}</dd></div>
            <div><dt>Total for this trail</dt><dd>{cost.total}{cost.estimate ? " (estimate)" : ""}</dd></div>
          </dl>
          {cost.note && <p className="pw-note">{cost.note}</p>}
        </> : <p>No published price for this study option.</p>}
        <p className="pw-note">Source: College Board, Trends in College Pricing and Student Aid 2025 (2025–26 sticker prices, before financial aid). Ask about the school’s net price calculator.</p>
      </section>}

      {ladder.points.length > 0 && data && <section aria-labelledby="pw-sheet-pay">
        <h2 id="pw-sheet-pay">Pay</h2>
        <dl className="pw-sheet-facts pw-sheet-pay">
          {ladder.points.map((point) => <div key={point.key}><dt>{point.label}</dt><dd>{point.text}</dd></div>)}
        </dl>
        <p className="pw-note">{paySource(data.occupation.pay)}. Everyone in the job, not a starting salary.{ladder.topCoded ? " “At least” marks a figure above the published cap." : ""}</p>
      </section>}

      <section aria-labelledby="pw-sheet-term">
        <h2 id="pw-sheet-term">{term ? `${term.term}: my picks` : "This term"}</h2>
        {!term && <p>No check-in yet. Go back and run one to add your classes here.</p>}
        {term && <>
          {term.schedule.length > 0 && <>
            <h3>Suggested schedule ({term.credits === null ? `usual load ${term.load} credits` : `${term.credits} of ${term.load} credits`})</h3>
            <ol>{term.schedule.map((item) => <li key={item}>{item}</li>)}</ol>
          </>}
          {term.picks.length > 0 && <table className="pw-sheet-table">
            <thead><tr><th scope="col">Course</th><th scope="col">Our read</th><th scope="col">Why</th></tr></thead>
            <tbody>{term.picks.map((pick) => <tr key={pick.title}><th scope="row">{pick.title}</th><td>{pick.verdict}</td><td>{pick.reason || "—"}</td></tr>)}</tbody>
          </table>}
          {term.cautions.length > 0 && <ul>{term.cautions.map((item) => <li key={item}>{item}</li>)}</ul>}
        </>}
      </section>

      <section aria-labelledby="pw-sheet-questions">
        <h2 id="pw-sheet-questions">Questions to ask</h2>
        {term && term.questions.length > 0
          ? <ol className="pw-questions">{term.questions.map((question) => <li key={question}>{question}</li>)}</ol>
          : <ol className="pw-questions">
            <li>Which of these courses does my program require, and in what order?</li>
            <li>Do any of them have prerequisites I haven’t met?</li>
            <li>Is this load realistic alongside my other commitments?</li>
          </ol>}
        <div className="pw-sheet-notes" aria-hidden="true"><span>Notes</span><i /><i /><i /></div>
      </section>

      <div className="pw-sheet-foot">
        <p>CareerQuest is educational guidance, not a guarantee of career outcomes. It cannot see your school’s degree requirements: your advisor’s word comes first.</p>
        {data && data.sources.map((source) => <p key={source.name}>{source.attribution}</p>)}
      </div>
    </article>
  </main>;
}
