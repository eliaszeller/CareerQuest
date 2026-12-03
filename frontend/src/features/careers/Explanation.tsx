import { useEffect, useState } from "react";
import { loadExplanation } from "./api";
import type { CareerExplanation } from "./contract";

export function Explanation({ soc, skills, goal }: { soc: string; skills: string[]; goal?: string }) {
  const [explanation, setExplanation] = useState<CareerExplanation | null>(null);
  const [failed, setFailed] = useState(false);
  const skillKey = skills.join("|");
  useEffect(() => {
    const controller = new AbortController();
    setExplanation(null);
    setFailed(false);
    loadExplanation(soc, skillKey ? skillKey.split("|") : [], goal, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setExplanation(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [soc, skillKey, goal]);

  if (failed) return null;
  if (!explanation) return <div className="cq-explain" aria-busy="true"><h5>Why this could fit</h5><p>Putting the facts together…</p></div>;
  return <div className="cq-explain">
    <h5>Why this could fit</h5>
    <p>{explanation.summary}</p>
    <ul>{explanation.points.map((point) => <li key={point.text}>{point.text}</li>)}</ul>
    <details>
      <summary>Where this comes from</summary>
      <ul className="cq-facts">{explanation.facts.map((fact) => <li key={fact.id}>{fact.text} <small>{fact.source}</small></li>)}</ul>
      <p className="cq-market-note">{explanation.generated_by === "model" ? `Written by ${explanation.model ?? "the local model"} from these facts.` : "Standard summary built from these facts."}</p>
      <p className="cq-market-note">{explanation.note}</p>
    </details>
  </div>;
}
