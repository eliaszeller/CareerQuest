import type { Ask, Milestone, Trail } from "./contract";
import { MILESTONE_KINDS, RATINGS } from "./model";
import type { SavedCheckin } from "./storage";

type Props = {
  studentName: string;
  career: string;
  trail: Trail;
  milestones: Milestone[];
  done: readonly string[];
  firstPaycheck: string;
  tuition: string;
  living: string;
  pricedFor: string;
  last: SavedCheckin | null;
  whoToAsk: Ask[];
  note: string;
  today: string;
};

/**
 * My plan as a printed sheet: black on white, every step with a box to tick by hand, the key
 * numbers, this term's classes and who to ask. Only shown when printing; the screen never sees it.
 */
export function PrintablePlan({ studentName, career, trail, milestones, done, firstPaycheck, tuition, living, pricedFor, last, whoToAsk, note, today }: Props) {
  const total = milestones.length;
  const ticked = milestones.filter((item) => done.includes(item.id)).length;
  return <section className="pw-print-sheet">
    <header className="pp-head">
      <h1>{studentName ? `${studentName}’s career plan` : "My career plan"}</h1>
      <p>Toward <strong>{career}</strong> by the {RATINGS[trail.rating].label.toLowerCase()} trail: {trail.name}</p>
      <p className="pp-meta">Printed {today} from CareerQuest · {ticked} of {total} steps done</p>
    </header>

    <dl className="pp-numbers">
      <div><dt>First paycheck in the field</dt><dd>{firstPaycheck}</dd></div>
      <div><dt>Tuition and fees</dt><dd>{tuition}</dd></div>
      <div><dt>Living costs</dt><dd>{living}</dd></div>
    </dl>
    <p className="pp-small">Priced for {pricedFor}. Sticker prices before grants, scholarships and loans.</p>

    {total > 0 && <>
      <h2>Steps on this trail</h2>
      <ol className="pp-steps">
        {milestones.map((item, index) => {
          const isDone = done.includes(item.id);
          return <li key={item.id} className={isDone ? "done" : undefined}>
            <span className="pp-box">{isDone ? "✓" : ""}</span>
            <div>
              <p className="pp-step-title"><span className="pp-step-no">Step {index + 1} of {total}</span> {item.label}</p>
              <p className="pp-step-meta">{MILESTONE_KINDS[item.kind].label}{item.timing ? ` · ${item.timing}` : ""}</p>
              {item.detail && <p className="pp-step-detail">{item.detail}</p>}
            </div>
          </li>;
        })}
      </ol>
    </>}

    {last && last.schedule.length > 0 && <>
      <h2>This term: {last.term}</h2>
      <ul className="pp-plain">{last.schedule.map((item, index) => <li key={index}><span className="pp-box" />{item}</li>)}</ul>
      <p className="pp-small">A suggested schedule, not a registration. Confirm it with your advisor first.</p>
    </>}

    <h2>Who to ask</h2>
    {whoToAsk.length > 0
      ? <ul className="pp-plain">{whoToAsk.map((item, index) => <li key={index}><span className="pp-box" /><strong>{item.who}:</strong> {item.question}</li>)}</ul>
      : <p>Start with your school counsellor or academic advisor: they can see your records, your school’s rules and your financial aid.</p>}

    <p className="pp-small pp-foot">{note} CareerQuest is educational guidance, not a guarantee. Pay is the national figure for everyone in the job.</p>
  </section>;
}
