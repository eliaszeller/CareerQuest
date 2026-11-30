// The saved plan lives only in this browser, under one localStorage key. Nothing here talks to
// the server. Every storage access is wrapped: private windows and full disks throw.
import { isCharacterProfile, stages, type CharacterProfile } from "../character/model";
import type { LifeStage, Rating, StudyOption, Verdict } from "./contract";

export const PLAN_KEY = "careerquest.plan.v1";
export const MAX_CHECKINS = 12;

export type SavedPick = { title: string; verdict: Verdict };
export type SavedCheckin = { term: string; saved_at: string; load_credits: number; picks: SavedPick[]; schedule: string[] };
export type SavedPlan = {
  version: 1;
  saved_at: string;
  soc: string;
  title: string;
  trail_id: Rating;
  study: StudyOption;
  target_salary?: number;
  life_stage: LifeStage;
  college_years_completed: number;
  checkins: SavedCheckin[];
  /** Present only when "Remember me on this device" is ticked. */
  profile?: CharacterProfile;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const RATINGS: readonly Rating[] = ["green", "blue", "black"];
const STUDY: readonly StudyOption[] = ["community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit"];
const VERDICTS: readonly Verdict[] = ["required", "priority", "good", "optional"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function isDate(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

function parseCheckin(value: unknown): SavedCheckin | null {
  if (!isRecord(value) || !isText(value.term, 80) || !isDate(value.saved_at)) return null;
  const load = typeof value.load_credits === "number" && Number.isFinite(value.load_credits) ? value.load_credits : 15;
  const picks: SavedPick[] = [];
  for (const pick of Array.isArray(value.picks) ? value.picks : []) {
    if (isRecord(pick) && isText(pick.title, 200) && VERDICTS.includes(pick.verdict as Verdict)) {
      picks.push({ title: pick.title, verdict: pick.verdict as Verdict });
    }
  }
  const schedule = (Array.isArray(value.schedule) ? value.schedule : []).filter((item): item is string => isText(item, 200));
  return { term: value.term, saved_at: value.saved_at, load_credits: Math.min(24, Math.max(3, load)), picks: picks.slice(0, 40), schedule: schedule.slice(0, 40) };
}

/** Turn whatever was in storage into a SavedPlan, or null if it is not one we can trust. */
export function parsePlan(value: unknown): SavedPlan | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (!isText(value.soc, 20) || !isText(value.title, 200) || !isDate(value.saved_at)) return null;
  if (!RATINGS.includes(value.trail_id as Rating) || !STUDY.includes(value.study as StudyOption)) return null;
  if (typeof value.life_stage !== "string" || !Object.hasOwn(stages, value.life_stage)) return null;
  const years = typeof value.college_years_completed === "number" && Number.isFinite(value.college_years_completed)
    ? Math.min(8, Math.max(0, Math.round(value.college_years_completed))) : 0;
  const checkins: SavedCheckin[] = [];
  for (const item of Array.isArray(value.checkins) ? value.checkins : []) {
    const checkin = parseCheckin(item);
    if (checkin) checkins.push(checkin);
  }
  const plan: SavedPlan = {
    version: 1, saved_at: value.saved_at, soc: value.soc, title: value.title,
    trail_id: value.trail_id as Rating, study: value.study as StudyOption,
    life_stage: value.life_stage as LifeStage, college_years_completed: years,
    checkins: checkins.slice(-MAX_CHECKINS),
  };
  if (typeof value.target_salary === "number" && Number.isFinite(value.target_salary) && value.target_salary > 0) {
    plan.target_salary = Math.round(value.target_salary);
  }
  if (isCharacterProfile(value.profile) && value.profile.approval_status === "approved") plan.profile = value.profile;
  return plan;
}

function defaultStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.localStorage; }
  catch { return null; }
}

export function loadPlan(storage: StorageLike | null = defaultStorage()): SavedPlan | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAN_KEY);
    return raw ? parsePlan(JSON.parse(raw)) : null;
  } catch { return null; }
}

/** Returns false when the browser refused to store the plan. */
export function savePlan(plan: SavedPlan, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(PLAN_KEY, JSON.stringify(plan)); return true; }
  catch { return false; }
}

export function clearPlan(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(PLAN_KEY); }
  catch { /* nothing to clear */ }
}

/** Add a check-in to the history. A second check-in for the same term replaces the first. */
export function withCheckin(plan: SavedPlan, checkin: SavedCheckin): SavedPlan {
  const same = (item: SavedCheckin) => item.term.trim().toLowerCase() === checkin.term.trim().toLowerCase();
  const checkins = [...plan.checkins.filter((item) => !same(item)), checkin].slice(-MAX_CHECKINS);
  return { ...plan, checkins, saved_at: checkin.saved_at };
}

/** The same plan with the profile attached (remember me) or removed. */
export function withProfile(plan: SavedPlan, profile: CharacterProfile | null): SavedPlan {
  const { profile: _dropped, ...rest } = plan;
  void _dropped;
  return profile && profile.approval_status === "approved" ? { ...rest, profile } : rest;
}

/** The most recent check-in for a term other than `term`, if there is one. */
export function previousCheckin(checkins: SavedCheckin[], term: string): SavedCheckin | null {
  const current = term.trim().toLowerCase();
  const earlier = checkins.filter((item) => item.term.trim().toLowerCase() !== current);
  return earlier.length ? earlier[earlier.length - 1] : null;
}
