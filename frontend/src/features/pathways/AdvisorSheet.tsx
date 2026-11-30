import type { StudyOption, Trail, TrailsResponse } from "./contract";
import type { CheckinSession } from "./drafts";
import {
  clampLoad, costView, courseName, creditTotal, educationNote, formatK, formatSavedDate, formatStart, payLadder, paySource,
  RATINGS, STUDY_OPTIONS, VERDICTS,
} from "./model";
import { RatingBadge } from "./parts";
import type { SavedCheckin } from "./storage";
import { GENERIC_LABEL, StageList } from "./TrailCard";
import "./pathways.css";

type Props = {
  /** The destination and the chosen trail, already loaded for this plan. */
  data: TrailsResponse;
  trail: Trail;
  studentName: string;
  targetSalary?: number;
  study: StudyOption;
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
export function AdvisorSheet({ data, trail, studentName, targetSalary, study, session, lastSaved, onBack }: Props) {
  const cost = costView(trail, study);
  const studyLabel = STUDY_OPTIONS.find((option) => option.id === study)?.label ?? "";
  const ladder = payLadder(data.occupation.pay, targetSalary);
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
        <h1 tabIndex={-1}>Take this to your advisor.</h1>
        <p>{studentName ? `${studentName} · ` : ""}{today}. A starting point for the conversation, not a decision. Numbers are national figures and published sticker prices.</p>
      </header>

      <section aria-labelledby="pw-sheet-destination">
        <h2 id="pw-sheet-destination">Destination</h2>
        <p className="pw-sheet-lead">{data.occupation.title}</p>
        <dl className="pw-sheet-facts">
          <div><dt>Typical entry</dt><dd>{educationNote(data.occupation)}</dd></div>
          <div><dt>Outlook</dt><dd>{data.occupation.outlook ? data.occupation.outlook.label : "Not available"}</dd></div>
          {targetSalary !== undefined && <div><dt>My pay target</dt><dd>{data.occupation.salary_check ? data.occupation.salary_check.note : formatK(targetSalary)}</dd></div>}
        </dl>
      </section>

      <section aria-labelledby="pw-sheet-trail">
        <h2 id="pw-sheet-trail">My trail</h2>
        <p className="pw-sheet-lead"><RatingBadge rating={trail.rating} /> {trail.name}</p>
        <p>{trail.generic ? `${RATINGS[trail.rating].pace} ` : ""}First paycheck in the field: {formatStart(trail.years_to_start).toLowerCase()}. {trail.workload}</p>
        {trail.generic && <p className="pw-generic">{GENERIC_LABEL}</p>}
        <StageList trail={trail} />
      </section>

      <section aria-labelledby="pw-sheet-cost">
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
      </section>

      {ladder.points.length > 0 && <section aria-labelledby="pw-sheet-pay">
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
            <ol>{term.schedule.map((item, index) => <li key={index}>{item}</li>)}</ol>
          </>}
          {term.picks.length > 0 && <table className="pw-sheet-table">
            <thead><tr><th scope="col">Course</th><th scope="col">Our read</th><th scope="col">Why</th></tr></thead>
            <tbody>{term.picks.map((pick, index) => <tr key={index}><th scope="row">{pick.title}</th><td>{pick.verdict}</td><td>{pick.reason || "—"}</td></tr>)}</tbody>
          </table>}
          {term.cautions.length > 0 && <ul>{term.cautions.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        </>}
      </section>

      <section aria-labelledby="pw-sheet-questions">
        <h2 id="pw-sheet-questions">Questions to ask</h2>
        {term && term.questions.length > 0
          ? <ol className="pw-questions">{term.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
          : <ol className="pw-questions">
            <li>Which of these courses does my program require, and in what order?</li>
            <li>Do any of them have prerequisites I haven’t met?</li>
            <li>Is this load realistic alongside my other commitments?</li>
          </ol>}
        <div className="pw-sheet-notes" aria-hidden="true"><span>Notes</span><i /><i /><i /></div>
      </section>

      <div className="pw-sheet-foot">
        <p>CareerQuest is educational guidance, not a guarantee of career outcomes. It cannot see your school’s degree requirements: your advisor’s word comes first.</p>
        {data.sources.map((source, index) => <p key={index}>{source.attribution}</p>)}
      </div>
    </article>
  </main>;
}
