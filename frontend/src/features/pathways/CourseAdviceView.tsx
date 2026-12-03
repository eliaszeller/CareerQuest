import type { Course, CourseAdvice, LifeStage, LoadUnit, Verdict } from "./contract";
import { courseName, creditTotal, formatLoad, VERDICTS } from "./model";
import { AskList, VerdictBadge, WrittenBy } from "./parts";

const ORDER: readonly Verdict[] = ["required", "priority", "good", "optional"];

type Props = { advice: CourseAdvice; courses: Course[]; term: string; load: number; unit: LoadUnit; lifeStage: LifeStage };

/** The advice for one term: a verdict per class, a suggested schedule with what was left out and why, and who to ask. */
export function CourseAdviceView({ advice, courses, term, load, unit, lifeStage }: Props) {
  const byId = new Map(courses.map((course) => [course.id, course]));
  const picks = [...advice.picks].filter((pick) => byId.has(pick.id)).sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  const scheduled = advice.schedule.ids.map((id) => byId.get(id)).filter((course): course is Course => course !== undefined);
  const skipped = advice.schedule.skipped.filter((item) => byId.has(item.id));
  const total = typeof advice.schedule.credits === "number" ? advice.schedule.credits : creditTotal(courses, advice.schedule.ids);
  const inClasses = unit === "classes";
  const school = lifeStage === "high_school";
  const hint = (verdict: Verdict) => verdict === "required" ? (school ? "You told us your school requires it." : VERDICTS.required.hint)
    : verdict === "optional" ? (school ? "Take it if you want it or your school needs it." : VERDICTS.optional.hint) : VERDICTS[verdict].hint;
  return <div className="pw-advice-result">
    <section aria-labelledby="pw-picks-title">
      <h3 id="pw-picks-title">{inClasses ? "Class by class" : "Course by course"}</h3>
      <ul className="pw-picks">
        {picks.map((pick) => {
          const course = byId.get(pick.id);
          return course ? <li key={pick.id} className={`pw-pick pw-pick-${pick.verdict}`}>
            <div className="pw-pick-top"><VerdictBadge verdict={pick.verdict} /><strong>{courseName(course)}</strong>{!inClasses && typeof course.credits === "number" && <span>{course.credits} cr</span>}</div>
            <p className="pw-pick-line">{hint(pick.verdict)}</p>
            <details className="pw-more">
              <summary>Why<span className="visually-hidden">: {courseName(course)}</span></summary>
              <p>{pick.reason}</p>
              {pick.builds.length > 0 && <p className="pw-builds"><span>Builds</span>{pick.builds.map((item, index) => <i key={index}>{item}</i>)}</p>}
            </details>
          </li> : null;
        })}
      </ul>
    </section>
    <section className="pw-schedule" aria-labelledby="pw-schedule-title">
      <h3 id="pw-schedule-title">Suggested schedule for {term}</h3>
      {scheduled.length ? <ol>{scheduled.map((course) => <li key={course.id}><span>{courseName(course)}</span>
        {!inClasses && <b>{typeof course.credits === "number" ? `${course.credits} cr` : "credits not listed"}</b>}</li>)}</ol>
        : <p>No schedule could be suggested from this list.</p>}
      <p className="pw-schedule-total">{inClasses
        ? <><strong>{formatLoad(scheduled.length, "classes")}</strong> against your usual {formatLoad(load, "classes")}.</>
        : <><strong>{total === null ? "Total credits unknown" : `${total} credits`}</strong> against your usual load of {load}.</>}</p>
      {advice.schedule.note && <p className="pw-note">{advice.schedule.note}</p>}
      {skipped.length > 0 && <div className="pw-skipped">
        <h4>Left out, and why</h4>
        <ul>{skipped.map((item) => { const course = byId.get(item.id); return course ? <li key={item.id}><strong>{courseName(course)}:</strong> {item.why}</li> : null; })}</ul>
      </div>}
    </section>
    {advice.ask.length > 0 && <details className="pw-more pw-more-block">
      <summary><h3 id="pw-questions-title">Who to ask</h3> <span>{advice.ask.length} question{advice.ask.length === 1 ? "" : "s"}</span></summary>
      <AskList items={advice.ask} />
    </details>}
    {advice.cautions.length > 0 && <details className="pw-more pw-more-block pw-cautions">
      <summary><h3 id="pw-cautions-title">Keep in mind</h3> <span>{advice.cautions.length} note{advice.cautions.length === 1 ? "" : "s"}</span></summary>
      <ul>{advice.cautions.map((caution, index) => <li key={index}>{caution}</li>)}</ul>
    </details>}
    <WrittenBy generatedBy={advice.generated_by} model={advice.model} />
    <p className="pw-note">{school
      ? "We can’t see your school’s requirements. Confirm this schedule with your school counsellor before you sign up."
      : "We can’t see your degree requirements. Confirm this schedule with your advisor before you register."}</p>
  </div>;
}
