// Small pieces shared by the pathways screens.
import { RATINGS, VERDICTS } from "./model";
import type { Rating, Verdict } from "./contract";

const STEPS = [
  { id: "character", label: "Character" },
  { id: "destination", label: "Destination" },
  { id: "trails", label: "Trails" },
  { id: "checkin", label: "Check-in" },
  { id: "roadmap", label: "Roadmap" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

export function PathwayProgress({ current }: { current: StepId }) {
  const active = STEPS.findIndex((step) => step.id === current);
  return <ol className="quest-progress" aria-label="CareerQuest progress">
    {STEPS.map((step, index) => <li key={step.id} className={index < active ? "complete" : index === active ? "active" : ""} aria-current={index === active ? "step" : undefined}>
      {index < active ? "✓ " : ""}{step.label}
    </li>)}
  </ol>;
}

/** Symbol, colour and words together, so the rating never depends on colour alone. */
export function RatingBadge({ rating, compact = false }: { rating: Rating; compact?: boolean }) {
  const info = RATINGS[rating];
  return <span className={`pw-rating pw-rating-${rating}`}>
    <span className="pw-rating-symbol" aria-hidden="true">{info.symbol}</span>
    <span>{compact ? info.label.split(" ")[0] : info.label}</span>
  </span>;
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const info = VERDICTS[verdict];
  return <span className={`pw-verdict pw-verdict-${verdict}`} title={info.hint}>
    <span aria-hidden="true">{info.symbol}</span> {info.label}
  </span>;
}

export function RememberMe({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="pw-remember">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span><strong>Remember me on this device</strong>
      <small>Keeps your character with your saved plan in this browser, so you can pick up next semester. Leave it off on a shared computer.</small></span>
  </label>;
}

/** Which engine wrote a piece of advice. Shown wherever the text could have come from a model. */
export function WrittenBy({ generatedBy, model }: { generatedBy: "model" | "template"; model?: string | null }) {
  return <p className="pw-written-by">
    {generatedBy === "model"
      ? <>Written by the class language model{model ? ` (${model})` : ""} using only the data shown here. It can still be wrong: check anything that matters.</>
      : <>Standard summary built from the data. No language model was used.</>}
  </p>;
}

export function DataNotBuilt() {
  return <div className="pw-state pw-state-warning" role="alert">
    <h2>Career data isn’t built on this computer yet.</h2>
    <p>CareerQuest needs its occupation data before it can list careers or trails. From the <code>backend</code> folder, run <code>python scripts/setup_data.py</code>, restart the backend, then reload this page.</p>
    <p>If the backend isn’t running at all, start it first. Your character is still here.</p>
  </div>;
}
