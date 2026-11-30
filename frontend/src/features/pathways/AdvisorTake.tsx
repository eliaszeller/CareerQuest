import { useEffect, useRef, useState } from "react";
import { loadAdvisor } from "./api";
import type { AdvisorPreference, AdvisorRequest, AdvisorResponse, Trail } from "./contract";
import { RatingBadge, WrittenBy } from "./parts";

const PREFERENCES: ReadonlyArray<{ id: AdvisorPreference; label: string }> = [
  { id: "balanced", label: "Balanced" },
  { id: "easiest", label: "Easiest pace" },
  { id: "cheapest", label: "Lowest cost" },
  { id: "fastest", label: "Fastest" },
];

type Props = {
  /** Everything except the preference, which is chosen here. */
  request: Omit<AdvisorRequest, "preference">;
  trails: Trail[];
  selected: Trail["id"] | null;
  onRecommend: (trail: Trail) => void;
};

/** A short, cited comparison of the trails. Only asked for when the student presses the button. */
export function AdvisorTake({ request, trails, selected, onRecommend }: Props) {
  const [preference, setPreference] = useState<AdvisorPreference>("balanced");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<AdvisorResponse | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  // A different job is a different question: drop the old answer.
  useEffect(() => { controller.current?.abort(); setAnswer(null); setError(""); setBusy(false); }, [request.soc]);

  const ask = async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setBusy(true); setError("");
    try {
      const result = await loadAdvisor({ ...request, preference }, current.signal);
      if (!current.signal.aborted) setAnswer(result);
    } catch {
      if (!current.signal.aborted) setError("We couldn’t get the advisor’s take just now. The trail cards above still have everything it would use.");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  };

  const facts = new Map((answer?.facts ?? []).map((fact) => [fact.id, fact.text]));
  const recommended = answer ? trails.find((trail) => trail.id === answer.recommended_trail) ?? null : null;
  return <section className="pw-panel pw-advisor" aria-labelledby="pw-advisor-title">
    <div className="pw-panel-head"><h2 id="pw-advisor-title">Advisor’s take</h2></div>
    <p>Tell us what matters most and we’ll compare the trails for you, with the facts behind each point.</p>
    <fieldset className="pw-block">
      <legend>What should it lean toward?</legend>
      <div className="choice-chips">
        {PREFERENCES.map((item) => <button key={item.id} type="button" className={preference === item.id ? "selected" : ""} aria-pressed={preference === item.id}
          onClick={() => setPreference(item.id)}>{item.label}</button>)}
      </div>
    </fieldset>
    <div className="pw-inline-actions">
      <button type="button" className="primary-button" disabled={busy} onClick={() => { void ask(); }}>{busy ? "Comparing the trails…" : answer ? "Ask again" : "Ask the advisor"}</button>
      {!answer && <p className="pw-privacy">Asking sends a short summary of your profile (skills and priorities) to the class model server.</p>}
    </div>
    {error && <p className="pw-error" role="alert">{error}</p>}
    {answer && <div className="pw-advice" role="status">
      <p className="pw-recommend"><span>Suggested trail</span> <RatingBadge rating={answer.recommended_trail} />{recommended ? <strong> {recommended.name}</strong> : null}</p>
      <ul>{answer.points.map((point) => <li key={point.text}>{point.text}{" "}
        {point.facts.map((id) => <a key={id} className="cq-cite" href={`#pw-fact-${id}`} title={facts.get(id)}>{id}</a>)}
      </li>)}</ul>
      {recommended && recommended.id !== selected && <button type="button" className="text-button" onClick={() => onRecommend(recommended)}>Choose this trail</button>}
      <details>
        <summary>Facts used ({answer.generated_by === "model" ? `written by ${answer.model ?? "the class model"}` : "standard summary"})</summary>
        <ol className="cq-facts">{answer.facts.map((fact) => <li key={fact.id} id={`pw-fact-${fact.id}`}><b>{fact.id}</b> {fact.text}</li>)}</ol>
      </details>
      <WrittenBy generatedBy={answer.generated_by} model={answer.model} />
    </div>}
  </section>;
}
