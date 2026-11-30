import { useEffect, type ReactNode } from "react";
import type { Rating, Trail, TrailsRequest, TrailsResponse } from "./contract";
import { useTrails } from "./hooks";
import { Problem, Waiting } from "./parts";
import "./pathways.css";

type Props = {
  request: TrailsRequest;
  title: string;
  trailId: Rating;
  cached: TrailsResponse | null;
  onLoaded: (data: TrailsResponse) => void;
  /** The career is still there but no longer offers the chosen trail. */
  onTrailGone: () => void;
  onPickAnother: () => void;
  onHome: () => void;
  children: (data: TrailsResponse, trail: Trail) => ReactNode;
};

/**
 * Stands in front of the screens that build on a chosen career and trail (check-in, advisor sheet,
 * roadmap, simulation). They open only once the server confirms the career still exists and still
 * offers that trail, so a student never plans against a career that has gone from the data.
 */
export function PlanGate({ request, title, trailId, cached, onLoaded, onTrailGone, onPickAnother, onHome, children }: Props) {
  const state = useTrails(request, cached, onLoaded);
  const gone = state.error?.kind === "not_found";
  // If a refresh fails for any other reason, what we already loaded for this career still stands.
  const data = state.data ?? (!gone && cached && cached.occupation.soc === request.soc ? cached : null);
  const trail = data ? data.trails.find((item) => item.id === trailId) ?? null : null;
  const trailGone = state.status === "ready" && state.data !== null && !trail;
  useEffect(() => { if (trailGone) onTrailGone(); }, [trailGone, onTrailGone]);

  if (data && trail) return <>{children(data, trail)}</>;
  return <main id="main" className="paths-page pw-page">
    <div className="paths-heading-row">
      <div><p className="kicker">Your plan</p><h1 tabIndex={-1}>{state.error ? "We couldn’t open your plan." : "Opening your plan…"}</h1>
        <p>Your plan for <strong>{title}</strong> is checked against the career data each time it opens.</p></div>
    </div>
    {state.error
      ? <Problem error={state.error} doing="opening your plan" onRetry={state.retry} onPickAnother={onPickAnother} />
      : <Waiting load={state}>Checking {title} against the career data…</Waiting>}
    {gone && <p className="pw-note">Check-ins you saved for this plan are still on this device. You can remove the plan from the home page.</p>}
    <div className="quest-footer"><button className="text-button" type="button" onClick={onHome}>← Back home</button></div>
  </main>;
}
