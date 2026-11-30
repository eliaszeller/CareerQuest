import { useEffect, useRef, useState } from "react";
import { loadTrails, PathwaysUnavailable } from "./api";
import type { TrailsRequest, TrailsResponse } from "./contract";

/** The latest value, once it has stopped changing for `delay` milliseconds. */
export function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState<T>(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export type TrailsState = { status: "loading" | "ready" | "unavailable" | "error"; data: TrailsResponse | null };

/**
 * Trails for one occupation. `cached` (from an earlier screen) is shown at once while a fresh copy
 * loads, and the last good response stays on screen while a changed request is in flight.
 */
export function useTrails(request: TrailsRequest, cached: TrailsResponse | null, onLoaded?: (data: TrailsResponse) => void): TrailsState {
  const usable = cached && cached.occupation.soc === request.soc ? cached : null;
  const [state, setState] = useState<TrailsState>({ status: usable ? "ready" : "loading", data: usable });
  const loaded = useRef(onLoaded);
  loaded.current = onLoaded;
  const { soc, life_stage: lifeStage, college_years_completed: years, target_salary: target } = request;
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ status: "loading", data: current.data && current.data.occupation.soc === soc ? current.data : null }));
    const body: TrailsRequest = { soc, life_stage: lifeStage };
    if (typeof years === "number") body.college_years_completed = years;
    if (typeof target === "number") body.target_salary = target;
    loadTrails(body, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", data });
        loaded.current?.(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: error instanceof PathwaysUnavailable ? "unavailable" : "error", data: null });
      });
    return () => controller.abort();
  }, [soc, lifeStage, years, target]);
  return state;
}
