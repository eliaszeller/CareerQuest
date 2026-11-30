import type { Course, CourseAdvice, Verdict } from "./contract";
import { courseName, creditTotal, VERDICTS } from "./model";
import { VerdictBadge, WrittenBy } from "./parts";

const ORDER: readonly Verdict[] = ["required", "priority", "good", "optional"];

/** The advice for one term: a verdict per course, a suggested schedule and questions to take along. */
export function CourseAdviceView({ advice, courses, term, loadCredits }: { advice: CourseAdvice; courses: Course[]; term: string; loadCredits: number }) {
  const byId = new Map(courses.map((course) => [course.id, course]));
  const picks = [...advice.picks].filter((pick) => byId.has(pick.id)).sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  const scheduled = advice.schedule.ids.map((id) => byId.get(id)).filter((course): course is Course => course !== undefined);
  const total = typeof advice.schedule.credits === "number" ? advice.schedule.credits : creditTotal(courses, advice.schedule.ids);
  return <div className="pw-advice-result">
    <section aria-labelledby="pw-picks-title">
      <h3 id="pw-picks-title">Course by course</h3>
      <p className="pw-note">{ORDER.map((verdict) => `${VERDICTS[verdict].label}: ${VERDICTS[verdict].hint}`).join(" ")}</p>
      <ul className="pw-picks">
        {picks.map((pick) => {
          const course = byId.get(pick.id);
          return course ? <li key={pick.id} className={`pw-pick pw-pick-${pick.verdict}`}>
            <div className="pw-pick-top"><VerdictBadge verdict={pick.verdict} /><strong>{courseName(course)}</strong>{typeof course.credits === "number" && <span>{course.credits} cr</span>}</div>
            <p>{pick.reason}</p>
            {pick.builds.length > 0 && <p className="pw-builds"><span>Builds</span>{pick.builds.map((item, index) => <i key={index}>{item}</i>)}</p>}
          </li> : null;
        })}
      </ul>
    </section>
    <section className="pw-schedule" aria-labelledby="pw-schedule-title">
      <h3 id="pw-schedule-title">Suggested schedule for {term}</h3>
      {scheduled.length ? <ol>{scheduled.map((course) => <li key={course.id}><span>{courseName(course)}</span><b>{typeof course.credits === "number" ? `${course.credits} cr` : "credits not listed"}</b></li>)}</ol>
        : <p>No schedule could be suggested from this list.</p>}
      <p className="pw-schedule-total"><strong>{total === null ? "Total credits unknown" : `${total} credits`}</strong> against your usual load of {loadCredits}.</p>
      {advice.schedule.note && <p className="pw-note">{advice.schedule.note}</p>}
    </section>
    {advice.advisor_questions.length > 0 && <section aria-labelledby="pw-questions-title">
      <h3 id="pw-questions-title">Questions for your school advisor</h3>
      <ol className="pw-questions">{advice.advisor_questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
    </section>}
    {advice.cautions.length > 0 && <section className="pw-cautions" aria-labelledby="pw-cautions-title">
      <h3 id="pw-cautions-title">Keep in mind</h3>
      <ul>{advice.cautions.map((caution, index) => <li key={index}>{caution}</li>)}</ul>
    </section>}
    <WrittenBy generatedBy={advice.generated_by} model={advice.model} />
    <p className="pw-note">We can’t see your school’s degree requirements or prerequisites. Confirm this schedule with your advisor before you register.</p>
  </div>;
}
