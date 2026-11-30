import type { Pay, SalaryCheck } from "./contract";
import { formatK, payLadder, paySource } from "./model";

type Props = {
  title: string;
  pay: Pay | null;
  targetSalary?: number;
  salaryCheck: SalaryCheck | null;
  /** The chosen trail's total cost under the current study option, already formatted. */
  cost: { trail: string; study: string; total: string; estimate: boolean } | null;
};

/** The p10–p90 pay range as a bar, with the same numbers as a list for screen readers and print. */
export function PayLadder({ title, pay, targetSalary, salaryCheck, cost }: Props) {
  const ladder = payLadder(pay, targetSalary);
  const first = ladder.points[0];
  const last = ladder.points[ladder.points.length - 1];
  return <section className="pw-panel pw-ladder" aria-labelledby="pw-ladder-title">
    <div className="pw-panel-head">
      <h2 id="pw-ladder-title">Pay ladder: {title}</h2>
      {pay && <span>{paySource(pay)}</span>}
    </div>
    {!ladder.points.length && <p>We don’t have pay figures for this job yet, so we can’t place a target on it.</p>}
    {ladder.drawable && first && last && <div className="pw-ladder-chart" aria-hidden="true">
      <div className="pw-ladder-bar">
        {ladder.points.map((point) => <i key={point.key} className={point.key === "median" ? "median" : ""} style={{ left: `${point.position}%` }} />)}
        {ladder.target && <b className={`target${ladder.target.position < 18 ? " start" : ladder.target.position > 82 ? " end" : ""}`} style={{ left: `${ladder.target.position}%` }}>
          <span>{ladder.target.outside === "above" ? "Your target →" : ladder.target.outside === "below" ? "← Your target" : "Your target"}</span>
        </b>}
      </div>
      <div className="pw-ladder-ends">
        <span>{first.label}<br />{first.text}</span>
        <span>{last.label}<br />{last.text}</span>
      </div>
    </div>}
    {ladder.points.length > 0 && <dl className="pw-ladder-numbers">
      {ladder.points.map((point) => <div key={point.key} className={point.key === "median" ? "median" : ""}><dt>{point.label}</dt><dd>{point.text}</dd></div>)}
      {ladder.target && <div className="target"><dt>Your target</dt><dd>{formatK(ladder.target.value)}</dd></div>}
    </dl>}
    {ladder.points.length > 0 && !ladder.drawable && <p className="pw-note">Only part of the pay range is published for this job, so there is no chart.</p>}
    {ladder.topCoded && <p className="pw-note">BLS doesn’t publish pay above a cap. “At least” means the real figure is that amount or higher.</p>}
    <div className="pw-ladder-verdict">
      <div>
        <h3>{targetSalary ? "Your target" : "Reading the range"}</h3>
        <p>{salaryCheck ? salaryCheck.note : targetSalary ? "We couldn’t compare your target with this job’s pay." : "Add a pay target on the destination screen to see where it sits in this range."}</p>
        <p className="pw-note">These figures describe everyone working in the job across the country. They are not steps you climb each year, and not a starting salary.</p>
      </div>
      <div>
        <h3>What this trail costs</h3>
        {cost ? <>
          <p className="pw-big">{cost.total}{cost.estimate && <small> estimate</small>}</p>
          <p className="pw-note">{cost.trail}, {cost.study.toLowerCase()}. Sticker price before financial aid.</p>
        </> : <p>Choose a trail above to see its cost beside the pay.</p>}
      </div>
    </div>
  </section>;
}
