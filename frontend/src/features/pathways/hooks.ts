import { useCallback, useEffect, useRef, useState } from "react";
import { asProblem, loadTrails, PathwaysError } from "./api";
import type { TrailsRequest, TrailsResponse } from "./contract";
import { discardUnreadable, LEGACY_PLAN_KEY, PLANS_KEY, readStore, updateStore, type PlanStore, type StoreRead } from "./storage";

/** The latest value, once it has stopped changing for `delay` milliseconds. */
export function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState<T>(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** True once `waiting` has lasted `delay` milliseconds. Keeps Cancel from flashing on quick replies. */
export function useSlow(waiting: boolean, delay = 700): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) { setSlow(false); return; }
    const timer = window.setTimeout(() => setSlow(true), delay);
    return () => window.clearTimeout(timer);
  }, [waiting, delay]);
  return waiting && slow;
}

export type Load<T> = {
  status: "loading" | "ready" | "failed";
  data: T | null;
  error: PathwaysError | null;
  /** Ask again with the same request. */
  retry: () => void;
  /** Stop waiting. The state becomes "failed" with a "cancelled" error, so Retry is offered. */
  cancel: () => void;
};

type LoadState<T> = Pick<Load<T>, "status" | "data" | "error">;

/**
 * Data that is fetched whenever `key` changes. The last good answer stays on screen while a new
 * request is in flight, as long as `keep` says it still belongs to this request.
 */
export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>, initial: T | null = null, keep?: (data: T) => boolean): Load<T> {
  const [state, setState] = useState<LoadState<T>>(() => ({ status: initial ? "ready" : "loading", data: initial, error: null }));
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ load, keep });
  latest.current = { load, keep };
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    active.current = request;
    const { load: start, keep: stillFits } = latest.current;
    setState((current) => ({ status: "loading", data: current.data && (!stillFits || stillFits(current.data)) ? current.data : null, error: null }));
    start(request.signal)
      .then((data) => { if (!request.signal.aborted) setState({ status: "ready", data, error: null }); })
      .catch((reason: unknown) => { if (!request.signal.aborted) setState({ status: "failed", data: null, error: asProblem(reason) }); });
    return () => request.abort();
  }, [key, attempt]);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const cancel = useCallback(() => {
    const request = active.current;
    if (!request || request.signal.aborted) return;
    request.abort();
    setState((current) => current.status === "loading" ? { status: "failed", data: null, error: new PathwaysError("cancelled") } : current);
  }, []);
  return { ...state, retry, cancel };
}

/**
 * Trails for one occupation. `cached` (from an earlier screen) is shown at once while a fresh copy
 * loads, and the last good response stays on screen while a changed request is in flight.
 */
export function useTrails(request: TrailsRequest, cached: TrailsResponse | null, onLoaded?: (data: TrailsResponse) => void): Load<TrailsResponse> {
  const { soc, life_stage: lifeStage, college_years_completed: years, target_salary: target } = request;
  const usable = cached && cached.occupation.soc === soc ? cached : null;
  const key = JSON.stringify([soc, lifeStage, years ?? null, target ?? null]);
  return useLoad(key, async (signal) => {
    const body: TrailsRequest = { soc, life_stage: lifeStage };
    if (typeof years === "number") body.college_years_completed = years;
    if (typeof target === "number") body.target_salary = target;
    const data = await loadTrails(body, signal);
    if (!signal.aborted) onLoaded?.(data);
    return data;
  }, usable, (data) => data.occupation.soc === soc);
}

export type Action = {
  busy: boolean;
  error: PathwaysError | null;
  /** Runs one request. Resolves to null when it failed, was cancelled, or another one is already running. */
  run: <T>(task: (signal: AbortSignal) => Promise<T>) => Promise<T | null>;
  /** Stop waiting and offer to try again. */
  cancel: () => void;
  /** Stop waiting and forget any error, for when the question itself has changed. */
  reset: () => void;
};

/** One request at a time, started by a button: a second click while it runs does nothing. */
export function useAction(): Action {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PathwaysError | null>(null);
  const active = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    const request = active.current;
    active.current = null;
    request?.abort();
    return request !== null;
  }, []);
  useEffect(() => () => { stop(); }, [stop]);
  const run = useCallback(async <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    if (active.current) return null;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setError(null);
    try {
      const result = await task(request.signal);
      return request.signal.aborted ? null : result;
    } catch (reason) {
      if (!request.signal.aborted) setError(asProblem(reason));
      return null;
    } finally {
      if (active.current === request) { active.current = null; setBusy(false); }
    }
  }, []);
  const cancel = useCallback(() => {
    if (!stop()) return;
    setBusy(false);
    setError(new PathwaysError("cancelled"));
  }, [stop]);
  const reset = useCallback(() => { stop(); setBusy(false); setError(null); }, [stop]);
  return { busy, error, run, cancel, reset };
}

export type Plans = StoreRead & {
  /** Re-reads what is stored, applies the change and writes it. False when the browser did not keep it. */
  update: (change: (store: PlanStore) => PlanStore) => boolean;
  /** Throws away stored plan data that cannot be read, after the student has agreed. */
  discardUnreadable: () => void;
};

/** The saved plans in this browser, kept in step with other tabs through the `storage` event. */
export function usePlans(): Plans {
  const [state, setState] = useState<StoreRead>(() => readStore());
  useEffect(() => {
    // A plan from the v1 key was merged into what we read: write it under the v2 key once.
    if (readStore().legacy === "merged") setState(updateStore((store) => store));
    const follow = (event: StorageEvent) => {
      if (event.key === null || event.key === PLANS_KEY || event.key === LEGACY_PLAN_KEY) setState(readStore());
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);
  const update = useCallback((change: (store: PlanStore) => PlanStore) => {
    const result = updateStore(change);
    setState(result);
    return result.saved;
  }, []);
  const discard = useCallback(() => setState(discardUnreadable()), []);
  return { ...state, update, discardUnreadable: discard };
}
