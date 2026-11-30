// Small pieces shared by the pathways screens.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PathwaysError } from "./api";
import type { AdvisorFact, Ask, MilestoneKind, Rating, Verdict } from "./contract";
import { useSlow, type Action, type Load } from "./hooks";
import { MILESTONE_KINDS, RATINGS, VERDICTS } from "./model";

// One purpose per screen: the job, the route and its price, this term's classes, what to do next.
const STEPS = [
  { id: "destination", label: "Destination" },
  { id: "trails", label: "Trail map" },
  { id: "checkin", label: "Check-in" },
  { id: "plan", label: "My plan" },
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

/** A milestone's kind as a symbol and a name. */
export function KindBadge({ kind }: { kind: MilestoneKind }) {
  const info = MILESTONE_KINDS[kind];
  return <span className="pw-kind"><span aria-hidden="true">{info.symbol}</span> {info.label}</span>;
}

/**
 * A section that starts closed. Its contents are only built once it has been opened, so a closed
 * section costs no requests and adds no length to the page. Once built they stay, so reopening
 * does not ask the server again.
 */
export function Fold({ id, title, hint, level = "h2", defaultOpen = false, children }: { id: string; title: string; hint?: string; level?: "h2" | "h3"; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const [built, setBuilt] = useState(defaultOpen);
  const Heading = level;
  return <section className={open ? "pw-fold open" : "pw-fold"} aria-labelledby={`${id}-title`}>
    <Heading id={`${id}-title`} className="pw-fold-heading">
      <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => { setOpen(!open); setBuilt(true); }}>
        <span className="pw-fold-mark" aria-hidden="true">{open ? "−" : "+"}</span>
        <span className="pw-fold-title">{title}</span>
        {hint && <span className="pw-fold-hint">{hint}</span>}
      </button>
    </Heading>
    <div id={`${id}-body`} className="pw-fold-body" hidden={!open}>{built && children}</div>
  </section>;
}

/** Sentences with the facts each one rests on, as links into the fact list below them. */
export function CitedList({ items, facts, prefix }: { items: Array<{ text: string; facts: string[] }>; facts: AdvisorFact[]; prefix: string }) {
  const known = new Map(facts.map((fact) => [fact.id, fact.text]));
  return <ul className="pw-cited">{items.map((item, index) => <li key={index}>{item.text}{" "}
    {item.facts.filter((id) => known.has(id)).map((id, place) => <a key={place} className="cq-cite" href={`#${prefix}-${id}`} title={known.get(id)}>{id}</a>)}
  </li>)}</ul>;
}

/** The fact list a CitedList links into. Closed until a citation is followed or it is opened. */
export function FactList({ facts, prefix, summary }: { facts: AdvisorFact[]; prefix: string; summary: string }) {
  if (!facts.length) return null;
  return <details className="pw-facts">
    <summary>{summary}</summary>
    <ol className="cq-facts">{facts.map((fact, index) => <li key={index} id={`${prefix}-${fact.id}`}><b>{fact.id}</b> {fact.text}</li>)}</ol>
  </details>;
}

/** Questions the app cannot answer, each with the person or office who can. */
export function AskList({ items }: { items: Ask[] }) {
  if (!items.length) return null;
  return <ul className="pw-ask">{items.map((item, index) => <li key={index}><strong>Ask your {item.who}:</strong> {item.question}</li>)}</ul>;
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

/** What went wrong with a request, in words for the student. `doing` reads like "looking up careers". */
export function problemText(error: PathwaysError, doing: string): { title: string; detail: string } {
  switch (error.kind) {
    case "network":
      return { title: "We can’t reach the CareerQuest server.", detail: "Check that you’re online. If you run CareerQuest on your own computer, check that the backend is started. Nothing you’ve entered is lost." };
    case "timeout":
      return { title: "We can’t reach the CareerQuest server.", detail: `It didn’t answer within ${error.waited} seconds, so we stopped waiting. Nothing you’ve entered is lost.` };
    case "not_built":
      return { title: "Career data isn’t built on this computer yet.", detail: "CareerQuest needs its occupation data before it can answer. Ask whoever set it up to build the data, then try again." };
    case "not_found":
      return { title: "We can’t find this career in the career data.", detail: "It may have been renamed or removed when the data was updated. Pick another destination to carry on." };
    case "cancelled":
      return { title: "Stopped.", detail: `We stopped ${doing}. Nothing was changed.` };
    default:
      return { title: `Something went wrong while ${doing}.`, detail: "The server’s answer wasn’t one we could use. Trying again often fixes it." };
  }
}

/** A failed load, with the way out: try again, or pick another career when this one is gone. */
export function Problem({ error, doing, onRetry, onPickAnother }: { error: PathwaysError; doing: string; onRetry: () => void; onPickAnother?: () => void }) {
  const { title, detail } = problemText(error, doing);
  const retry = useRef<HTMLButtonElement>(null);
  // If focus was on a control that has just gone (Cancel, usually), pick it up here instead of losing it.
  useEffect(() => { if (document.activeElement === document.body) retry.current?.focus({ preventScroll: true }); }, []);
  return <div className={error.kind === "cancelled" ? "pw-state" : "pw-state pw-state-warning"} role="alert">
    <h2>{title}</h2>
    {error.kind === "not_built"
      ? <p>CareerQuest needs its occupation data before it can list careers or trails. From the <code>backend</code> folder, run <code>python scripts/setup_data.py</code>, restart the backend, then try again. Nothing you’ve entered is lost.</p>
      : <p>{detail}</p>}
    <div className="pw-inline-actions">
      {error.kind === "not_found" && onPickAnother && <button type="button" className="primary-button" onClick={onPickAnother}>Pick another destination</button>}
      <button ref={retry} type="button" className="text-button" onClick={onRetry}>Try again</button>
    </div>
  </div>;
}

/** The line shown while a load is in flight. Cancel appears once the wait is long enough to notice. */
export function Waiting({ load, children }: { load: Pick<Load<unknown>, "status" | "cancel">; children: ReactNode }) {
  const slow = useSlow(load.status === "loading");
  return <div className="pw-state pw-waiting">
    <p role="status">{children}</p>
    {slow && <button type="button" className="text-button" onClick={load.cancel}>Cancel</button>}
  </div>;
}

/**
 * A primary button that starts a request. While it runs the button stays focusable (so keyboard
 * focus is not dropped) but ignores clicks, and Cancel appears beside it after a moment.
 */
export function ActionButton({ action, busyLabel, disabled = false, onClick, children }: { action: Pick<Action, "busy" | "cancel">; busyLabel: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const wasBusy = useRef(false);
  const slow = useSlow(action.busy);
  useEffect(() => {
    // Focus sat on Cancel, which has just gone: hand it back to the button it belonged to.
    if (wasBusy.current && !action.busy && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
    wasBusy.current = action.busy;
  }, [action.busy]);
  return <>
    <button ref={button} type="button" className="primary-button" disabled={disabled && !action.busy} aria-disabled={action.busy || undefined}
      onClick={() => { if (!action.busy) onClick(); }}>{action.busy ? busyLabel : children}</button>
    {slow && <button type="button" className="text-button" onClick={action.cancel}>Cancel</button>}
  </>;
}
