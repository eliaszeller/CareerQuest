import { useEffect, useState } from "react";
import type { StudyOption, Trail } from "./contract";
import { costView, effortLabel, formatStart, formatYears, RATINGS, STAGE_KINDS, STAGE_SYMBOLS } from "./model";
import { RatingBadge } from "./parts";

export const GENERIC_LABEL = "Typical route for jobs at this education level. Check the specifics for this job.";

export function StageList({ trail }: { trail: Trail }) {
  return <ol className="pw-stages">
    {trail.stages.map((stage, index) => <li key={`${stage.label}-${index}`} className={`pw-stage pw-stage-${stage.kind}`}>
      <div className="pw-stage-top">
        <span className="pw-stage-kind">{STAGE_SYMBOLS[stage.kind] ? `${STAGE_SYMBOLS[stage.kind]} ` : ""}{STAGE_KINDS[stage.kind]}</span>
        <strong>{stage.label}</strong>
      </div>
      <div className="pw-stage-meta">
        {stage.years.high > 0 && <span>{formatYears(stage.years)}</span>}
        {stage.paid && <span className="pw-paid">Paid</span>}
      </div>
      {stage.note && <p>{stage.note}</p>}
    </li>)}
  </ol>;
}

/** Wide screens show every card in full. On a phone a card opens when it is chosen or asked for. */
function startsOpen(): boolean {
  return typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 861px)").matches;
}

type Props = { trail: Trail; trails: Trail[]; study: StudyOption; selected: boolean; onSelect: () => void };

export function TrailCard({ trail, trails, study, selected, onSelect }: Props) {
  const cost = costView(trail, study);
  const headingId = `pw-trail-${trail.id}`;
  const detailId = `pw-trail-${trail.id}-detail`;
  const [open, setOpen] = useState(startsOpen);
  useEffect(() => { if (selected) setOpen(true); }, [selected]);
  const effort = effortLabel(trail, trails);
  const livingLeftOut = cost !== null && cost.living === "Not counted" && cost.tuition !== "None counted";
  return <article className={`pw-trail pw-trail-${trail.rating}${selected ? " selected" : ""}`} aria-labelledby={headingId}>
    <header>
      <RatingBadge rating={trail.rating} />
      <h3 id={headingId}>{trail.name}</h3>
      <p>{trail.tagline}</p>
      {/* The stock pace line fits the generic templates only: a hand-written route (an associate
          nursing degree, an apprenticeship) describes its own load under Workload. */}
      {trail.generic && <p className="pw-pace">{RATINGS[trail.rating].pace}</p>}
      {effort && <p className="pw-effort">{effort}.</p>}
    </header>
    {trail.generic && <p className="pw-generic">{GENERIC_LABEL}</p>}
    <dl className="pw-trail-facts">
      <div><dt>First paycheck in the field</dt><dd>{formatStart(trail.years_to_start)}
        {trail.years_to_full_pay && <span className="pw-fact-extra">Full pay {formatStart(trail.years_to_full_pay).toLowerCase()}</span>}</dd></div>
      <div><dt>Tuition and fees</dt><dd>{cost ? cost.tuition : "No figure"}{cost?.estimate && cost.tuition !== "None counted" && <small> estimate</small>}</dd></div>
      <div><dt>Living costs</dt><dd>{cost ? cost.living : "No figure"}{cost?.estimate && cost.living !== "Not counted" && <small> estimate</small>}</dd></div>
      <div><dt>Workload</dt><dd className="pw-plain">{trail.workload}</dd></div>
    </dl>
    {livingLeftOut && <p className="pw-note">Living costs are left out of this price. That isn’t the same as free.</p>}
    <button type="button" className="pw-link pw-trail-more" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen(!open)}>
      {open ? "Hide" : "Show"} the {trail.stages.length === 1 ? "stage" : `${trail.stages.length} stages`} and trade-offs</button>
    <div id={detailId} hidden={!open}>
      <h4>Stages</h4>
      <StageList trail={trail} />
      <div className="pw-proscons">
        <div><h4>What helps</h4><ul>{trail.pros.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
        <div><h4>What it costs you</h4><ul>{trail.cons.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
      </div>
      <p className="pw-best"><strong>Best for:</strong> {trail.best_for}</p>
    </div>
    <button type="button" className="pw-choose" aria-pressed={selected} onClick={onSelect}>
      {selected ? "✓ Chosen trail" : `Choose the ${RATINGS[trail.rating].label.split(" ")[0].toLowerCase()} trail`}
    </button>
  </article>;
}
