// Saved plans live only in this browser, under one localStorage key, one plan per destination:
//
//   careerquest.plans.v2 = {
//     version: 2,
//     active: soc | null,                       // the plan a returning student lands on
//     plans: { [soc]: SavedPlan },
//     profile?: CharacterProfile                // beside the plans, not inside one: present only
//   }                                           // when "Remember me on this device" is ticked
//
//   SavedPlan = { saved_at, soc, title, trail_id, study, living, custom_tuition?, target_salary?,
//                 life_stage, grade?, college_years_completed, credits_completed?,
//                 milestones_done: string[], shortlist: string[], checkins: SavedCheckin[] }
//   SavedCheckin = { term, saved_at, load_credits, load_unit?, picks: [{ title, verdict }],
//                    schedule: string[], todo?: string[], ask?: [{ who, question }] }
//
// A plan written before living, milestones_done and shortlist existed is read with their defaults
// ("campus", [], []), and a plan saved by the first version (careerquest.plan.v1) is moved across
// the first time it is seen. Nothing here talks to the server. Every storage access is wrapped:
// private windows and full disks throw. Every write re-reads what is stored first, so two tabs add
// to each other's work instead of overwriting it.
import { isCharacterProfile, stages, type CharacterProfile } from "../character/model";
import type { Ask, Grade, LifeStage, Living, LoadUnit, Rating, StudyOption, Verdict } from "./contract";
import { isGrade, isKey, isRecord, LIVING_IDS, LOAD_UNITS, RATING_IDS, readAsk, STUDY_IDS, VERDICT_IDS } from "./guards";

export const PLANS_KEY = "careerquest.plans.v2";
export const LEGACY_PLAN_KEY = "careerquest.plan.v1";
export const MAX_CHECKINS = 12;
/** Far more careers than one student plans for; it only bounds the work done on hostile data. */
const MAX_PLANS = 40;

export type SavedPick = { title: string; verdict: Verdict };
export type SavedCheckin = {
  term: string;
  saved_at: string;
  /** The usual load for the term. Counted in credits unless `load_unit` says classes. */
  load_credits: number;
  load_unit?: LoadUnit;
  picks: SavedPick[];
  schedule: string[];
  /** The milestone ids set out as "three things" when this check-in was saved. */
  todo?: string[];
  /** Who to ask, as the advice gave it, so My plan can show it on a later visit. */
  ask?: Ask[];
};
export type SavedPlan = {
  saved_at: string;
  soc: string;
  title: string;
  trail_id: Rating;
  study: StudyOption;
  living: Living;
  /** The student's own school's yearly tuition. Required for study "my_school". */
  custom_tuition?: number;
  target_salary?: number;
  life_stage: LifeStage;
  /** A high-school student's grade, so the milestones stay timed to it. */
  grade?: Grade;
  college_years_completed: number;
  /** Present when the student gave credits: college_years_completed is derived from it. */
  credits_completed?: number;
  /** Ticked milestones, by their stable ids. */
  milestones_done: string[];
  /** Milestones the student marked "doesn’t apply to me". Left out when there are none, as in plans saved before it existed. */
  milestones_skipped?: string[];
  /** Up to three careers being compared, as O*NET codes. */
  shortlist: string[];
  checkins: SavedCheckin[];
};
const MAX_TICKS = 200;
/** Everything about a plan except its history, which is merged in from storage. */
export type PlanFields = Omit<SavedPlan, "saved_at" | "checkins">;

export type PlanStore = {
  version: 2;
  /** The plan the Welcome back card leads with. Null only when there are no plans. */
  active: string | null;
  plans: Record<string, SavedPlan>;
  profile?: CharacterProfile;
};

export type StoreRead = {
  store: PlanStore;
  /**
   * Why saved plans cannot be used, if they cannot:
   * - newer: written by a later version of CareerQuest. Never touched.
   * - unreadable: damaged. Not overwritten until the student removes it.
   * - blocked: the browser refuses storage access.
   */
  issue: "newer" | "unreadable" | "blocked" | null;
  /** Plans inside a readable store that failed their checks and were left out. */
  skipped: number;
  /** What became of a careerquest.plan.v1 value: merged into `store`, or damaged and left alone. */
  legacy: "none" | "merged" | "unreadable";
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const SOC = /^\d{2}-\d{4}\.\d{2}$/;

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function isDate(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));
}
function time(iso: string): number {
  return Date.parse(iso);
}

/** Terms match whatever the capitals and spacing: "spring  2027" is "Spring 2027". */
export function termKey(term: string): string {
  return term.trim().replace(/\s+/g, " ").toLowerCase();
}

function parseCheckin(value: unknown): SavedCheckin | null {
  if (!isRecord(value) || !isText(value.term, 80) || !isDate(value.saved_at)) return null;
  const unit: LoadUnit = isKey(LOAD_UNITS, value.load_unit) ? value.load_unit : "credits";
  const [least, most, usual] = unit === "classes" ? [1, 10, 6] : [3, 24, 15];
  const load = typeof value.load_credits === "number" && Number.isFinite(value.load_credits) ? value.load_credits : usual;
  const picks: SavedPick[] = [];
  for (const pick of Array.isArray(value.picks) ? value.picks.slice(0, 40) : []) {
    if (isRecord(pick) && isText(pick.title, 200) && isKey(VERDICT_IDS, pick.verdict)) picks.push({ title: pick.title, verdict: pick.verdict });
  }
  const schedule = (Array.isArray(value.schedule) ? value.schedule.slice(0, 40) : []).filter((item): item is string => isText(item, 200));
  const checkin: SavedCheckin = { term: value.term, saved_at: value.saved_at, load_credits: Math.min(most, Math.max(least, load)), picks, schedule };
  if (unit === "classes") checkin.load_unit = unit;
  const todo = ids(value.todo, 3);
  if (todo.length) checkin.todo = todo;
  const ask: Ask[] = [];
  for (const item of Array.isArray(value.ask) ? value.ask.slice(0, 8) : []) {
    const entry = readAsk(item);
    if (entry && entry.who.length <= 120 && entry.question.length <= 400) ask.push(entry);
  }
  if (ask.length) checkin.ask = ask;
  return checkin;
}

/** A list of short ids we stored ourselves: strings only, no repeats, at most `max`. */
function ids(value: unknown, max: number): string[] {
  const kept: string[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (isText(item, 80) && !kept.includes(item)) kept.push(item);
    if (kept.length >= max) break;
  }
  return kept;
}

/** Turn whatever was in storage into a SavedPlan, or null if it is not one we can trust. */
export function parsePlan(value: unknown): SavedPlan | null {
  if (!isRecord(value)) return null;
  if (typeof value.soc !== "string" || !SOC.test(value.soc) || !isText(value.title, 200) || !isDate(value.saved_at)) return null;
  if (!isKey(RATING_IDS, value.trail_id) || !isKey(STUDY_IDS, value.study) || !isKey(stages, value.life_stage)) return null;
  const years = typeof value.college_years_completed === "number" && Number.isFinite(value.college_years_completed)
    ? Math.min(8, Math.max(0, Math.round(value.college_years_completed))) : 0;
  const checkins: SavedCheckin[] = [];
  for (const item of Array.isArray(value.checkins) ? value.checkins.slice(0, 200) : []) {
    const checkin = parseCheckin(item);
    if (checkin) checkins.push(checkin);
  }
  const tuition = typeof value.custom_tuition === "number" && Number.isFinite(value.custom_tuition) && value.custom_tuition >= 0 && value.custom_tuition <= 200_000
    ? Math.round(value.custom_tuition) : undefined;
  const plan: SavedPlan = {
    saved_at: value.saved_at, soc: value.soc, title: value.title, trail_id: value.trail_id,
    // "My school" only means something with the tuition that prices it.
    study: value.study === "my_school" && tuition === undefined ? "public_in_state" : value.study,
    living: isKey(LIVING_IDS, value.living) ? value.living : "campus",
    life_stage: value.life_stage, college_years_completed: years,
    milestones_done: ids(value.milestones_done, MAX_TICKS), shortlist: ids(value.shortlist, 3).filter((soc) => SOC.test(soc)),
    checkins: mergeCheckins([], checkins).checkins,
  };
  // A step is done or it does not apply, never both: done wins.
  const skipped = ids(value.milestones_skipped, MAX_TICKS).filter((id) => !plan.milestones_done.includes(id));
  if (skipped.length) plan.milestones_skipped = skipped;
  if (tuition !== undefined) plan.custom_tuition = tuition;
  if (isGrade(value.grade) && plan.life_stage === "high_school") plan.grade = value.grade;
  if (typeof value.credits_completed === "number" && Number.isFinite(value.credits_completed) && value.credits_completed >= 0) {
    plan.credits_completed = Math.min(240, Math.round(value.credits_completed));
  }
  if (typeof value.target_salary === "number" && Number.isFinite(value.target_salary) && value.target_salary > 0) {
    plan.target_salary = Math.round(value.target_salary);
  }
  return plan;
}

function parseProfile(value: unknown): CharacterProfile | undefined {
  return isCharacterProfile(value) && value.approval_status === "approved" ? value : undefined;
}

export function emptyStore(): PlanStore {
  return { version: 2, active: null, plans: {} };
}

/** The saved plan for one career, if there is one. */
export function planFor(store: PlanStore, soc: string | null | undefined): SavedPlan | null {
  return typeof soc === "string" && Object.hasOwn(store.plans, soc) ? store.plans[soc] : null;
}

/** Every saved plan, most recently saved first. */
export function listPlans(store: PlanStore): SavedPlan[] {
  return Object.values(store.plans).sort((a, b) => time(b.saved_at) - time(a.saved_at));
}

function parseStore(value: Record<string, unknown>): { store: PlanStore; skipped: number } {
  const store = emptyStore();
  let skipped = 0;
  const entries = isRecord(value.plans) ? Object.entries(value.plans) : [];
  for (const [soc, raw] of entries.slice(0, MAX_PLANS)) {
    const plan = parsePlan(raw);
    if (plan && plan.soc === soc) store.plans[soc] = plan;
    else skipped += 1;
  }
  skipped += Math.max(0, entries.length - MAX_PLANS);
  store.active = planFor(store, typeof value.active === "string" ? value.active : null)?.soc ?? listPlans(store)[0]?.soc ?? null;
  const profile = parseProfile(value.profile);
  if (profile && store.active) store.profile = profile;
  return { store, skipped };
}

function defaultStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.localStorage; }
  catch { return null; }
}

/** What is saved in this browser right now. Reads only: nothing is written or removed. */
export function readStore(storage: StorageLike | null = defaultStorage()): StoreRead {
  const blocked: StoreRead = { store: emptyStore(), issue: "blocked", skipped: 0, legacy: "none" };
  if (!storage) return blocked;
  let current: string | null;
  let old: string | null;
  try {
    current = storage.getItem(PLANS_KEY);
    old = storage.getItem(LEGACY_PLAN_KEY);
  } catch { return blocked; }

  const result: StoreRead = { store: emptyStore(), issue: null, skipped: 0, legacy: "none" };
  if (current !== null) {
    let value: unknown;
    try { value = JSON.parse(current); }
    catch { value = undefined; }
    if (isRecord(value) && typeof value.version === "number" && value.version > 2) result.issue = "newer";
    else if (!isRecord(value) || value.version !== 2) result.issue = "unreadable";
    else Object.assign(result, parseStore(value));
  }
  if (old !== null) {
    let value: unknown;
    try { value = JSON.parse(old); }
    catch { value = undefined; }
    const plan = isRecord(value) && value.version === 1 ? parsePlan(value) : null;
    if (!plan) result.legacy = "unreadable";
    else if (!result.issue) {
      // Shown as part of the store straight away; the next write puts it under the v2 key.
      const existing = planFor(result.store, plan.soc);
      const merged = existing ? { ...existing, checkins: mergeCheckins(plan.checkins, existing.checkins).checkins } : plan;
      result.store = { ...result.store, plans: { ...result.store.plans, [plan.soc]: merged }, active: result.store.active ?? plan.soc };
      const profile = isRecord(value) ? parseProfile(value.profile) : undefined;
      if (profile && !result.store.profile) result.store.profile = profile;
      result.legacy = "merged";
    }
  }
  return result;
}

/**
 * Read what is stored, apply `change`, and write the result. Returns the new state, with
 * `saved: false` when nothing was written: storage is blocked or full, or it holds plan data this
 * version cannot read (which is never overwritten).
 */
export function updateStore(change: (store: PlanStore) => PlanStore, storage: StorageLike | null = defaultStorage()): StoreRead & { saved: boolean } {
  const before = readStore(storage);
  if (!storage || before.issue) return { ...before, saved: false };
  const next = change(before.store);
  try {
    if (Object.keys(next.plans).length === 0) storage.removeItem(PLANS_KEY);
    else storage.setItem(PLANS_KEY, JSON.stringify(next));
    if (before.legacy === "merged") storage.removeItem(LEGACY_PLAN_KEY);
  } catch {
    return { ...before, saved: false };
  }
  return { ...readStore(storage), saved: true };
}

/** Remove stored plan data that cannot be read. Only called after the student has agreed. */
export function discardUnreadable(storage: StorageLike | null = defaultStorage()): StoreRead {
  const now = readStore(storage);
  try {
    if (now.issue === "unreadable") storage?.removeItem(PLANS_KEY);
    if (now.legacy === "unreadable") storage?.removeItem(LEGACY_PLAN_KEY);
  } catch { /* storage is blocked: there is nothing we can remove */ }
  return readStore(storage);
}

/**
 * Two check-in histories as one: a term appears once (the later save wins), oldest first, and only
 * the most recent MAX_CHECKINS are kept. `dropped` names the terms that no longer fit.
 */
export function mergeCheckins(mine: SavedCheckin[], theirs: SavedCheckin[]): { checkins: SavedCheckin[]; dropped: string[] } {
  const all = [...mine, ...theirs];
  const latest = new Map<string, SavedCheckin>();
  for (const item of all) {
    const known = latest.get(termKey(item.term));
    if (!known || time(item.saved_at) >= time(known.saved_at)) latest.set(termKey(item.term), item);
  }
  // Array.sort is stable: check-ins saved at the same moment stay in the order they were added.
  const kept = all.filter((item, index) => latest.get(termKey(item.term)) === item && all.indexOf(item) === index)
    .sort((a, b) => time(a.saved_at) - time(b.saved_at));
  const cut = Math.max(0, kept.length - MAX_CHECKINS);
  return { checkins: kept.slice(cut), dropped: kept.slice(0, cut).map((item) => item.term) };
}

/** Add a check-in to the history. A second check-in for the same term replaces the first. */
export function withCheckin(plan: SavedPlan, checkin: SavedCheckin): SavedPlan {
  return { ...plan, checkins: mergeCheckins(plan.checkins, [checkin]).checkins, saved_at: checkin.saved_at };
}

function attachProfile(store: PlanStore, profile: CharacterProfile | null | undefined): PlanStore {
  if (profile === undefined) return store;
  const { profile: _old, ...rest } = store;
  void _old;
  return profile && profile.approval_status === "approved" && rest.active ? { ...rest, profile } : rest;
}

/**
 * Save the plan for one career and make it the active one. Its stored check-ins are kept.
 * `profile`: a character to remember, null to forget the remembered one, undefined to leave it.
 */
export function putPlan(store: PlanStore, fields: PlanFields, profile?: CharacterProfile | null, now: Date = new Date()): PlanStore {
  if (!SOC.test(fields.soc)) return store;
  const plan: SavedPlan = { ...fields, title: fields.title.slice(0, 200), saved_at: now.toISOString(), checkins: planFor(store, fields.soc)?.checkins ?? [] };
  return attachProfile({ ...store, active: plan.soc, plans: { ...store.plans, [plan.soc]: plan } }, profile);
}

/** Save a check-in into the plan for its career, creating or updating that plan from `fields`. */
export function putCheckin(store: PlanStore, fields: PlanFields, checkin: SavedCheckin, profile?: CharacterProfile | null): { store: PlanStore; dropped: string[] } {
  const base = putPlan(store, fields, profile, new Date(checkin.saved_at));
  const plan = planFor(base, fields.soc);
  if (!plan) return { store, dropped: [] };
  const merged = mergeCheckins(plan.checkins, [checkin]);
  return { store: { ...base, plans: { ...base.plans, [plan.soc]: { ...plan, checkins: merged.checkins } } }, dropped: merged.dropped };
}

/**
 * Change part of a plan that is already saved (ticks, the shortlist) without touching the rest.
 * Does nothing when there is no plan for that career.
 */
export function patchPlan(store: PlanStore, soc: string, patch: Partial<Pick<SavedPlan, "milestones_done" | "milestones_skipped" | "shortlist">>): PlanStore {
  const plan = planFor(store, soc);
  if (!plan) return store;
  const next: SavedPlan = { ...plan };
  if (patch.milestones_done) next.milestones_done = ids(patch.milestones_done, MAX_TICKS);
  if (patch.milestones_skipped) {
    const skipped = ids(patch.milestones_skipped, MAX_TICKS).filter((id) => !next.milestones_done.includes(id));
    if (skipped.length) next.milestones_skipped = skipped; else delete next.milestones_skipped;
  }
  if (patch.shortlist) next.shortlist = ids(patch.shortlist, 3).filter((item) => SOC.test(item));
  return { ...store, plans: { ...store.plans, [soc]: next } };
}

/** Remove one career's plan. The remembered character goes with the last plan. */
export function removePlan(store: PlanStore, soc: string): PlanStore {
  if (!planFor(store, soc)) return store;
  const plans = { ...store.plans };
  delete plans[soc];
  const next: PlanStore = { ...store, plans };
  next.active = planFor(next, store.active)?.soc ?? listPlans(next)[0]?.soc ?? null;
  return next.active ? next : emptyStore();
}

export function setActive(store: PlanStore, soc: string): PlanStore {
  return planFor(store, soc) ? { ...store, active: soc } : store;
}

/** Remember this character with the saved plans, or forget it (null). */
export function setProfile(store: PlanStore, profile: CharacterProfile | null): PlanStore {
  return attachProfile(store, profile);
}

/** The most recent check-in for a term other than `term`, if there is one. */
export function previousCheckin(checkins: SavedCheckin[], term: string): SavedCheckin | null {
  const current = termKey(term);
  const earlier = checkins.filter((item) => termKey(item.term) !== current);
  return earlier.length ? earlier[earlier.length - 1] : null;
}
