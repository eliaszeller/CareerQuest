import { useEffect, useRef, useState } from "react";
import { loadAdvisor } from "./api";
import type { AdvisorPreference, AdvisorRequest, AdvisorResponse, Trail } from "./contract";
import { PREFERENCES } from "./drafts";
import { useAction } from "./hooks";
import { ActionButton, problemText, RatingBadge, WrittenBy } from "./parts";

const ORDER: readonly AdvisorPreference[] = ["balanced", "easiest", "cheapest", "fastest"];

type Props = {
  /** Everything except the preference, which is chosen here. */
  request: Omit<AdvisorRequest, "preference">;
  trails: Trail[];
  selected: Trail["id"] | null;
  onRecommend: (trail: Trail) => void;
  /** Null until the student picks one: we never choose a leaning for them. */
  preference: AdvisorPreference | null;
  onPreference: (preference: AdvisorPreference) => void;
};

/** A short, cited comparison of the trails. Only asked for when the student presses the button. */
export function AdvisorTake({ request, trails, selected, onRecommend, preference, onPreference }: Props) {
  const [answer, setAnswer] = useState<AdvisorResponse | null>(null);
  const action = useAction();
  const { reset } = action;
  const result = useRef<HTMLParagraphElement>(null);
  // A different job is a different question: drop the old answer.
  useEffect(() => { reset(); setAnswer(null); }, [request.soc, reset]);

  const ask = async () => {
    if (!preference) return;
    const reply = await action.run((signal) => loadAdvisor({ ...request, preference }, signal));
    if (!reply) return;
    setAnswer(reply);
    window.setTimeout(() => result.current?.focus(), 0);
  };

  const facts = new Map((answer?.facts ?? []).map((fact) => [fact.id, fact.text]));
  const recommended = answer ? trails.find((trail) => trail.id === answer.recommended_trail) ?? null : null;
  const problem = action.error ? problemText(action.error, "comparing the trails") : null;
  return <section className="pw-panel pw-advisor" aria-labelledby="pw-advisor-title">
    <div className="pw-panel-head"><h2 id="pw-advisor-title">Advisor’s take</h2></div>
    <p>Tell us what matters most and we’ll compare the trails for you, with the facts behind each point.</p>
    <fieldset className="pw-block">
      <legend>What should it lean toward?</legend>
      <div className="choice-chips">
        {ORDER.map((id) => <button key={id} type="button" className={preference === id ? "selected" : ""} aria-pressed={preference === id}
          onClick={() => onPreference(id)}>{PREFERENCES[id]}</button>)}
      </div>
    </fieldset>
    <div className="pw-inline-actions">
      <ActionButton action={action} busyLabel="Comparing the trails…" disabled={!preference} onClick={() => { void ask(); }}>{action.error ? "Try again" : answer ? "Ask again" : "Ask the advisor"}</ActionButton>
      {!preference && <small>Pick what it should lean toward first.</small>}
      {!answer && <p className="pw-privacy">Asking sends a short summary of your profile (your skills and any priorities you picked) to the class model server.</p>}
    </div>
    {problem && <p className="pw-error" role="alert"><strong>{problem.title}</strong> {action.error?.kind === "server" ? "The trail cards above still have everything it would use." : problem.detail}</p>}
    {answer && <div className="pw-advice">
      <p className="pw-recommend" ref={result} tabIndex={-1}><span>Suggested trail</span> <RatingBadge rating={answer.recommended_trail} />{recommended ? <strong> {recommended.name}</strong> : null}</p>
      <ul>{answer.points.map((point, index) => <li key={index}>{point.text}{" "}
        {point.facts.map((id, place) => <a key={place} className="cq-cite" href={`#pw-fact-${id}`} title={facts.get(id)}>{id}</a>)}
      </li>)}</ul>
      {recommended && recommended.id !== selected && <button type="button" className="text-button" onClick={() => onRecommend(recommended)}>Choose this trail</button>}
      <details>
        <summary>Facts used ({answer.generated_by === "model" ? `written by ${answer.model ?? "the class model"}` : "standard summary"})</summary>
        <ol className="cq-facts">{answer.facts.map((fact, index) => <li key={index} id={`pw-fact-${fact.id}`}><b>{fact.id}</b> {fact.text}</li>)}</ol>
      </details>
      <WrittenBy generatedBy={answer.generated_by} model={answer.model} />
    </div>}
  </section>;
}
