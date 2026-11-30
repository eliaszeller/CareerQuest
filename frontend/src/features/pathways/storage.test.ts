import { describe, expect, it } from "vitest";
import { emptyProfile } from "../character/model";
import {
  discardUnreadable, emptyStore, LEGACY_PLAN_KEY, listPlans, MAX_CHECKINS, mergeCheckins, parsePlan, patchPlan, planFor, PLANS_KEY, previousCheckin,
  putCheckin, putPlan, readStore, removePlan, setActive, setProfile, termKey, updateStore, withCheckin,
  type PlanFields, type PlanStore, type SavedCheckin, type SavedPlan,
} from "./storage";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}
const brokenStorage = {
  getItem: (): string | null => { throw new Error("blocked"); },
  setItem: (): void => { throw new Error("full"); },
  removeItem: (): void => { throw new Error("blocked"); },
};
/** Reads fine, but every write fails: a full disk. */
function fullStorage(initial: Record<string, string>) {
  const storage = memoryStorage(initial);
  return { ...storage, setItem: (): void => { throw new Error("quota"); } };
}

const NURSE = "29-1141.00";
const ELECTRICIAN = "47-2111.00";
const nurse: PlanFields = { soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", living: "campus", target_salary: 80000, life_stage: "college", college_years_completed: 1, milestones_done: [], shortlist: [] };
const electrician: PlanFields = { soc: ELECTRICIAN, title: "Electricians", trail_id: "green", study: "community_college_start", living: "campus", life_stage: "college", college_years_completed: 0, milestones_done: [], shortlist: [] };
/** A plan exactly as the previous version of the app stored it: before living, ticks and the shortlist existed. */
const earlier = { saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", target_salary: 80000, life_stage: "college", college_years_completed: 1, checkins: [] };
const plan: SavedPlan = { ...nurse, saved_at: "2026-09-01T12:00:00.000Z", checkins: [] };
const checkin = (term: string, saved = "2026-09-02T12:00:00.000Z"): SavedCheckin => ({
  term, saved_at: saved, load_credits: 15, picks: [{ title: "BIOL 201 Human Anatomy", verdict: "priority" }], schedule: ["BIOL 201 Human Anatomy"],
});
const approved = { ...emptyProfile(), name: "Maya", life_stage: "college" as const, approval_status: "approved" as const };
const stored = (store: PlanStore) => memoryStorage({ [PLANS_KEY]: JSON.stringify(store) });
const twoPlans = (): PlanStore => putPlan(putPlan(emptyStore(), nurse, null, new Date("2026-09-01T12:00:00.000Z")), electrician, null, new Date("2026-09-03T12:00:00.000Z"));

describe("plans stored per career", () => {
  it("keeps the keys the design names", () => {
    expect(PLANS_KEY).toBe("careerquest.plans.v2");
    expect(LEGACY_PLAN_KEY).toBe("careerquest.plan.v1");
  });

  it("round-trips a store through storage", () => {
    const storage = memoryStorage();
    const result = updateStore((store) => putPlan(store, nurse, null, new Date("2026-09-01T12:00:00.000Z")), storage);
    expect(result.saved).toBe(true);
    expect(JSON.parse(storage.data.get(PLANS_KEY) ?? "{}")).toEqual({ version: 2, active: NURSE, plans: { [NURSE]: plan } });
    expect(readStore(storage)).toEqual({ store: { version: 2, active: NURSE, plans: { [NURSE]: plan } }, issue: null, skipped: 0, legacy: "none" });
  });

  it("never mixes one career's check-ins into another's", () => {
    const storage = memoryStorage();
    updateStore((store) => putCheckin(store, nurse, checkin("Fall 2026")).store, storage);
    updateStore((store) => putPlan(store, electrician), storage);
    updateStore((store) => putCheckin(store, electrician, checkin("Spring 2027", "2027-01-10T12:00:00.000Z")).store, storage);
    const { store } = readStore(storage);
    expect(store.active).toBe(ELECTRICIAN);
    expect(planFor(store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
    expect(planFor(store, ELECTRICIAN)?.checkins.map((item) => item.term)).toEqual(["Spring 2027"]);
    expect(planFor(store, NURSE)?.trail_id).toBe("blue");
  });

  it("keeps a plan's check-ins when the plan is saved again", () => {
    const first = putCheckin(emptyStore(), nurse, checkin("Fall 2026")).store;
    const again = putPlan(first, { ...nurse, trail_id: "green", study: "private_nonprofit" });
    expect(planFor(again, NURSE)).toMatchObject({ trail_id: "green", study: "private_nonprofit" });
    expect(planFor(again, NURSE)?.checkins).toHaveLength(1);
  });

  it("switches and removes plans one at a time", () => {
    const store = twoPlans();
    expect(listPlans(store).map((item) => item.title)).toEqual(["Electricians", "Registered Nurses"]);
    expect(setActive(store, NURSE).active).toBe(NURSE);
    expect(setActive(store, "00-0000.00").active).toBe(ELECTRICIAN);
    const one = removePlan(store, ELECTRICIAN);
    expect(Object.keys(one.plans)).toEqual([NURSE]);
    expect(one.active).toBe(NURSE);
    expect(removePlan(one, NURSE)).toEqual(emptyStore());
    expect(removePlan(store, "00-0000.00")).toBe(store);
  });

  it("removes the key when the last plan goes", () => {
    const storage = stored(putPlan(emptyStore(), nurse));
    expect(updateStore((store) => removePlan(store, NURSE), storage).saved).toBe(true);
    expect(storage.data.has(PLANS_KEY)).toBe(false);
  });

  it("refuses codes that are not occupation codes", () => {
    expect(putPlan(emptyStore(), { ...nurse, soc: "__proto__" })).toEqual(emptyStore());
    expect(planFor(twoPlans(), "constructor")).toBeNull();
    expect(planFor(twoPlans(), null)).toBeNull();
    expect(parsePlan({ ...plan, soc: "nurse" })).toBeNull();
  });
});

describe("what version 2 plans gained: living, own tuition, credits, ticks and a shortlist", () => {
  it("reads a plan saved before they existed, with their defaults", () => {
    const storage = memoryStorage({ [PLANS_KEY]: JSON.stringify({ version: 2, active: NURSE, plans: { [NURSE]: { ...earlier, checkins: [checkin("Fall 2026")] } } }) });
    const read = readStore(storage);
    expect(read).toMatchObject({ issue: null, skipped: 0 });
    const migrated = planFor(read.store, NURSE);
    expect(migrated).toMatchObject({ living: "campus", milestones_done: [], shortlist: [], trail_id: "blue", college_years_completed: 1, target_salary: 80000 });
    expect(migrated?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
    expect(migrated && "custom_tuition" in migrated).toBe(false);
    expect(migrated && "credits_completed" in migrated).toBe(false);
    expect(migrated && "grade" in migrated).toBe(false);
    // The next write stores it in the full shape, and nothing is lost on the way.
    updateStore((store) => patchPlan(store, NURSE, { milestones_done: ["class-prereqs"] }), storage);
    const saved = JSON.parse(storage.data.get(PLANS_KEY) ?? "{}");
    expect(saved.plans[NURSE]).toMatchObject({ living: "campus", milestones_done: ["class-prereqs"], shortlist: [], target_salary: 80000 });
    expect(saved.plans[NURSE].checkins).toHaveLength(1);
  });

  it("keeps every new field through a round trip", () => {
    const full: PlanFields = { ...nurse, study: "my_school", living: "home", custom_tuition: 9500, credits_completed: 64, college_years_completed: 2,
      milestones_done: ["class-prereqs", "money-fafsa"], shortlist: [NURSE, "23-1011.00"] };
    const storage = memoryStorage();
    updateStore((store) => putPlan(store, full), storage);
    expect(planFor(readStore(storage).store, NURSE)).toMatchObject(full);
    const school: PlanFields = { ...nurse, life_stage: "high_school", grade: 11, college_years_completed: 0 };
    updateStore((store) => putPlan(store, school), storage);
    expect(planFor(readStore(storage).store, NURSE)?.grade).toBe(11);
  });

  it("guards each new field against values it cannot trust", () => {
    const parsed = parsePlan({ ...earlier, living: "tent", custom_tuition: 9_999_999, credits_completed: 900, grade: 11,
      milestones_done: ["a", "a", "", 7, null, "x".repeat(81), "b"], shortlist: [NURSE, "nurse", NURSE, "23-1011.00", "13-1111.00", "47-2111.00"] });
    expect(parsed).toMatchObject({ living: "campus", credits_completed: 240, milestones_done: ["a", "b"], shortlist: [NURSE, "23-1011.00"] });
    expect(parsed && "custom_tuition" in parsed).toBe(false);
    // A grade belongs to a high-school student only.
    expect(parsed && "grade" in parsed).toBe(false);
    expect(parsePlan({ ...earlier, life_stage: "high_school", grade: 13 })?.grade).toBeUndefined();
    expect(parsePlan({ ...earlier, milestones_done: "all", shortlist: { 0: NURSE } })).toMatchObject({ milestones_done: [], shortlist: [] });
    expect(parsePlan({ ...earlier, milestones_done: Array.from({ length: 500 }, (_, index) => `m${index}`) })?.milestones_done).toHaveLength(200);
  });

  it("only keeps 'my school' when the tuition that prices it is there", () => {
    expect(parsePlan({ ...earlier, study: "my_school" })?.study).toBe("public_in_state");
    expect(parsePlan({ ...earlier, study: "my_school", custom_tuition: 9500 })).toMatchObject({ study: "my_school", custom_tuition: 9500 });
    expect(parsePlan({ ...earlier, study: "my_school", custom_tuition: 0 })).toMatchObject({ study: "my_school", custom_tuition: 0 });
  });

  it("saves ticks and the shortlist into an existing plan without touching the rest", () => {
    const store = putCheckin(emptyStore(), nurse, checkin("Fall 2026")).store;
    const ticked = patchPlan(store, NURSE, { milestones_done: ["class-prereqs", "class-prereqs", "exam-nclex"] });
    expect(planFor(ticked, NURSE)).toMatchObject({ milestones_done: ["class-prereqs", "exam-nclex"], shortlist: [], trail_id: "blue" });
    expect(planFor(ticked, NURSE)?.checkins).toHaveLength(1);
    expect(planFor(ticked, NURSE)?.saved_at).toBe(planFor(store, NURSE)?.saved_at);
    expect(planFor(patchPlan(ticked, NURSE, { shortlist: [ELECTRICIAN, "bad"] }), NURSE)).toMatchObject({ shortlist: [ELECTRICIAN], milestones_done: ["class-prereqs", "exam-nclex"] });
    // No plan for that career: nothing is created.
    expect(patchPlan(store, ELECTRICIAN, { milestones_done: ["x"] })).toBe(store);
  });

  it("keeps a check-in's unit, its three things and who to ask, and drops what it cannot trust", () => {
    const rich = { ...checkin("Fall 2026"), load_credits: 6, load_unit: "classes", todo: ["a", "b", "c", "d"],
      ask: [{ who: "school counsellor", question: "Which of these do colleges expect?" }, { who: "", question: "No one to ask" }, "junk"] };
    const parsed = parsePlan({ ...earlier, checkins: [rich, { ...checkin("Spring 2027"), load_credits: 99, load_unit: "classes" }, { ...checkin("Summer 2027"), load_unit: "furlongs", todo: "all" }] });
    expect(parsed?.checkins[0]).toMatchObject({ load_credits: 6, load_unit: "classes", todo: ["a", "b", "c"], ask: [{ who: "school counsellor", question: "Which of these do colleges expect?" }] });
    expect(parsed?.checkins[1]).toMatchObject({ load_credits: 10, load_unit: "classes" });
    expect(parsed?.checkins[2].load_credits).toBe(15);
    expect(parsed && "load_unit" in parsed.checkins[2]).toBe(false);
    expect(parsed && "todo" in parsed.checkins[2]).toBe(false);
    expect(parsed && "ask" in parsed.checkins[2]).toBe(false);
  });
});

describe("the remembered character", () => {
  it("is stored once, beside the plans, and only when approved", () => {
    const store = putPlan(emptyStore(), nurse, approved);
    expect(store.profile?.name).toBe("Maya");
    expect(readStore(stored(store)).store.profile?.name).toBe("Maya");
    expect("profile" in putPlan(store, nurse, null)).toBe(false);
    expect(putPlan(store, nurse).profile?.name).toBe("Maya");
    expect("profile" in setProfile(store, { ...approved, approval_status: "draft" })).toBe(false);
    expect("profile" in setProfile(emptyStore(), approved)).toBe(false);
  });

  it("goes when the last plan is removed", () => {
    expect("profile" in removePlan(putPlan(emptyStore(), nurse, approved), NURSE)).toBe(false);
    expect(removePlan(putPlan(twoPlans(), nurse, approved), NURSE).profile?.name).toBe("Maya");
  });

  it("is dropped on read when it is not a real profile", () => {
    const storage = memoryStorage({ [PLANS_KEY]: JSON.stringify({ ...putPlan(emptyStore(), nurse), profile: { name: "not a profile" } }) });
    expect(readStore(storage).store.profile).toBeUndefined();
  });
});

describe("moving a version 1 plan across", () => {
  const v1 = { version: 1, ...earlier, checkins: [checkin("Fall 2026")], profile: approved };

  it("shows the old plan at once and stores it under the new key on the next write", () => {
    const storage = memoryStorage({ [LEGACY_PLAN_KEY]: JSON.stringify(v1) });
    const read = readStore(storage);
    expect(read.legacy).toBe("merged");
    expect(read.store.active).toBe(NURSE);
    expect(planFor(read.store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
    expect(read.store.profile?.name).toBe("Maya");
    expect(storage.data.has(PLANS_KEY)).toBe(false);

    const written = updateStore((store) => store, storage);
    expect(written.saved).toBe(true);
    expect(written.legacy).toBe("none");
    expect(storage.data.has(LEGACY_PLAN_KEY)).toBe(false);
    const saved = JSON.parse(storage.data.get(PLANS_KEY) ?? "{}");
    expect(saved.version).toBe(2);
    expect(saved.plans[NURSE].title).toBe("Registered Nurses");
    // A version 1 plan gains the version 2 fields on the way across.
    expect(saved.plans[NURSE]).toMatchObject({ living: "campus", milestones_done: [], shortlist: [] });
    expect("version" in saved.plans[NURSE]).toBe(false);
    expect("profile" in saved.plans[NURSE]).toBe(false);
    expect(saved.profile.name).toBe("Maya");
  });

  it("merges into a version 2 store that already has that career", () => {
    const current = putCheckin(putPlan(emptyStore(), { ...nurse, trail_id: "green" }), { ...nurse, trail_id: "green" }, checkin("Spring 2027", "2027-01-10T12:00:00.000Z")).store;
    const storage = memoryStorage({ [PLANS_KEY]: JSON.stringify(current), [LEGACY_PLAN_KEY]: JSON.stringify(v1) });
    const { store, legacy } = readStore(storage);
    expect(legacy).toBe("merged");
    expect(planFor(store, NURSE)?.trail_id).toBe("green");
    expect(planFor(store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026", "Spring 2027"]);
  });

  it("keeps the old key if the new one cannot be written", () => {
    const storage = fullStorage({ [LEGACY_PLAN_KEY]: JSON.stringify(v1) });
    const result = updateStore((store) => store, storage);
    expect(result.saved).toBe(false);
    expect(storage.data.has(LEGACY_PLAN_KEY)).toBe(true);
    expect(planFor(result.store, NURSE)?.title).toBe("Registered Nurses");
  });

  it("reports a damaged old plan and leaves it alone", () => {
    for (const raw of ["{not json", JSON.stringify({ ...v1, version: 0 }), JSON.stringify([v1]), JSON.stringify({ ...v1, trail_id: "red" }), "null"]) {
      const storage = memoryStorage({ [LEGACY_PLAN_KEY]: raw });
      const read = readStore(storage);
      expect(read.legacy).toBe("unreadable");
      expect(read.issue).toBeNull();
      expect(read.store).toEqual(emptyStore());
      expect(updateStore((store) => putPlan(store, electrician), storage).saved).toBe(true);
      expect(storage.data.get(LEGACY_PLAN_KEY)).toBe(raw);
      expect(discardUnreadable(storage).legacy).toBe("none");
      expect(storage.data.has(LEGACY_PLAN_KEY)).toBe(false);
      expect(storage.data.has(PLANS_KEY)).toBe(true);
    }
  });
});

describe("stored data we cannot use", () => {
  it("never overwrites a plan saved by a newer version", () => {
    const raw = JSON.stringify({ version: 99, something: "new" });
    const storage = memoryStorage({ [PLANS_KEY]: raw });
    expect(readStore(storage)).toEqual({ store: emptyStore(), issue: "newer", skipped: 0, legacy: "none" });
    const result = updateStore((store) => putPlan(store, nurse), storage);
    expect(result.saved).toBe(false);
    expect(result.issue).toBe("newer");
    expect(storage.data.get(PLANS_KEY)).toBe(raw);
    expect(discardUnreadable(storage).issue).toBe("newer");
    expect(storage.data.get(PLANS_KEY)).toBe(raw);
  });

  it("does not migrate over a newer store either", () => {
    const storage = memoryStorage({ [PLANS_KEY]: JSON.stringify({ version: 3 }), [LEGACY_PLAN_KEY]: JSON.stringify({ version: 1, ...plan }) });
    const read = readStore(storage);
    expect(read.issue).toBe("newer");
    expect(read.legacy).toBe("none");
    expect(updateStore((store) => store, storage).saved).toBe(false);
    expect(storage.data.has(LEGACY_PLAN_KEY)).toBe(true);
  });

  it("does not overwrite damaged data until the student removes it", () => {
    for (const raw of ["{broken", "[]", "null", JSON.stringify({ version: 1 }), JSON.stringify({ version: "2", plans: {} }), "x".repeat(200_000)]) {
      const storage = memoryStorage({ [PLANS_KEY]: raw });
      expect(readStore(storage).issue).toBe("unreadable");
      expect(updateStore((store) => putPlan(store, nurse), storage).saved).toBe(false);
      expect(storage.data.get(PLANS_KEY)).toBe(raw);
      expect(discardUnreadable(storage).issue).toBeNull();
      expect(storage.data.has(PLANS_KEY)).toBe(false);
      expect(updateStore((store) => putPlan(store, nurse), storage).saved).toBe(true);
    }
  });

  it("leaves out single plans that fail their checks and says how many", () => {
    const good = putPlan(emptyStore(), nurse);
    const raw = { ...good, active: ELECTRICIAN, plans: { ...good.plans, [ELECTRICIAN]: { ...plan, soc: ELECTRICIAN, trail_id: "red" }, "13-2011.00": { ...plan, soc: NURSE } } };
    const read = readStore(memoryStorage({ [PLANS_KEY]: JSON.stringify(raw) }));
    expect(read.issue).toBeNull();
    expect(read.skipped).toBe(2);
    expect(Object.keys(read.store.plans)).toEqual([NURSE]);
    expect(read.store.active).toBe(NURSE);
  });

  it("copes with a very large store", () => {
    const many: Record<string, unknown> = {};
    for (let index = 0; index < 500; index++) many[`11-${String(1000 + index)}.00`] = { ...plan, soc: `11-${String(1000 + index)}.00`, checkins: Array.from({ length: 300 }, (_, term) => checkin(`Term ${term}`)) };
    const read = readStore(memoryStorage({ [PLANS_KEY]: JSON.stringify({ version: 2, active: null, plans: many }) }));
    expect(Object.keys(read.store.plans)).toHaveLength(40);
    expect(read.skipped).toBe(460);
    expect(Object.values(read.store.plans).every((item) => item.checkins.length <= MAX_CHECKINS)).toBe(true);
  });

  it("never throws when the browser blocks storage", () => {
    expect(readStore(brokenStorage)).toEqual({ store: emptyStore(), issue: "blocked", skipped: 0, legacy: "none" });
    expect(readStore(null).issue).toBe("blocked");
    expect(updateStore((store) => putPlan(store, nurse), brokenStorage).saved).toBe(false);
    expect(updateStore((store) => putPlan(store, nurse), null).saved).toBe(false);
    expect(() => discardUnreadable(brokenStorage)).not.toThrow();
  });

  it("reports a full disk without losing what was stored", () => {
    const before = putCheckin(emptyStore(), nurse, checkin("Fall 2026")).store;
    const storage = fullStorage({ [PLANS_KEY]: JSON.stringify(before) });
    const result = updateStore((store) => putCheckin(store, nurse, checkin("Spring 2027")).store, storage);
    expect(result.saved).toBe(false);
    expect(planFor(result.store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
  });
});

describe("reading one plan", () => {
  it("repairs what it can and drops what it cannot trust", () => {
    const parsed = parsePlan({
      ...plan, college_years_completed: 40, target_salary: -5, extra: "ignored", version: 1,
      checkins: [checkin("Fall 2026"), { term: "", saved_at: "x" }, { ...checkin("Spring 2027"), picks: [{ title: "A", verdict: "great" }], load_credits: 99 }],
      profile: { name: "not a profile" },
    });
    expect(parsed?.college_years_completed).toBe(8);
    expect(parsed?.target_salary).toBeUndefined();
    expect(parsed?.checkins.map((item) => item.term)).toEqual(["Fall 2026", "Spring 2027"]);
    expect(parsed?.checkins[1].picks).toEqual([]);
    expect(parsed?.checkins[1].load_credits).toBe(24);
    expect(parsed && "extra" in parsed).toBe(false);
    expect(parsed && "profile" in parsed).toBe(false);
    expect(parsed && "version" in parsed).toBe(false);
  });

  it("rejects values that are not a plan", () => {
    expect(parsePlan({ ...plan, trail_id: "red" })).toBeNull();
    expect(parsePlan({ ...plan, study: "abroad" })).toBeNull();
    expect(parsePlan({ ...plan, life_stage: "toString" })).toBeNull();
    expect(parsePlan({ ...plan, saved_at: "yesterday-ish" })).toBeNull();
    expect(parsePlan({ ...plan, title: "" })).toBeNull();
    expect(parsePlan(null)).toBeNull();
    expect(parsePlan([plan])).toBeNull();
  });
});

describe("check-in history", () => {
  it("adds check-ins, replaces the same term, and caps the history", () => {
    const once = withCheckin(plan, checkin("Fall 2026"));
    const twice = withCheckin(once, { ...checkin("fall  2026 ", "2026-09-05T12:00:00.000Z"), schedule: ["CHEM 110"] });
    expect(twice.checkins).toHaveLength(1);
    expect(twice.checkins[0].schedule).toEqual(["CHEM 110"]);
    expect(twice.saved_at).toBe("2026-09-05T12:00:00.000Z");
    let many = plan;
    for (let index = 0; index < MAX_CHECKINS + 3; index++) many = withCheckin(many, checkin(`Term ${index}`));
    expect(many.checkins).toHaveLength(MAX_CHECKINS);
    expect(many.checkins[0].term).toBe("Term 3");
    expect(plan.checkins).toHaveLength(0);
  });

  it("names the term it drops when the history is full", () => {
    let store = emptyStore();
    for (let index = 0; index < MAX_CHECKINS; index++) store = putCheckin(store, nurse, checkin(`Term ${index}`, `2026-09-${String(index + 1).padStart(2, "0")}T12:00:00.000Z`)).store;
    const same = putCheckin(store, nurse, checkin("term 5", "2026-10-01T12:00:00.000Z"));
    expect(same.dropped).toEqual([]);
    const next = putCheckin(store, nurse, checkin("Term 12", "2026-10-01T12:00:00.000Z"));
    expect(next.dropped).toEqual(["Term 0"]);
    expect(planFor(next.store, NURSE)?.checkins).toHaveLength(MAX_CHECKINS);
    expect(planFor(next.store, NURSE)?.checkins[0].term).toBe("Term 1");
  });

  it("merges two histories by term, newest save winning", () => {
    const mine = [checkin("Fall 2026", "2026-09-02T12:00:00.000Z"), checkin("Spring 2027", "2027-01-05T12:00:00.000Z")];
    const theirs = [{ ...checkin("SPRING 2027", "2027-01-09T12:00:00.000Z"), schedule: ["CHEM 110"] }, checkin("Summer 2027", "2027-05-01T12:00:00.000Z")];
    const merged = mergeCheckins(mine, theirs);
    expect(merged.checkins.map((item) => item.term)).toEqual(["Fall 2026", "SPRING 2027", "Summer 2027"]);
    expect(merged.checkins[1].schedule).toEqual(["CHEM 110"]);
    expect(merged.dropped).toEqual([]);
    expect(mergeCheckins(theirs, mine).checkins.map((item) => item.term)).toEqual(["Fall 2026", "SPRING 2027", "Summer 2027"]);
    expect(mergeCheckins(mine, mine).checkins).toHaveLength(2);
    expect(termKey("  Spring   2027 ")).toBe("spring 2027");
  });

  it("adds to what another tab saved instead of overwriting it", () => {
    const storage = memoryStorage();
    updateStore((store) => putCheckin(store, nurse, checkin("Spring 2027")).store, storage);
    // Tab A read the store here and still holds this copy. Tab B then saves a later term.
    const staleCopy = readStore(storage).store;
    updateStore((store) => putCheckin(store, nurse, checkin("Summer 2027", "2027-05-01T12:00:00.000Z")).store, storage);
    // Tab A saves again. The change is applied to what is stored now, not to its stale copy.
    updateStore((store) => putCheckin(store, nurse, checkin("Fall 2027", "2027-08-20T12:00:00.000Z")).store, storage);
    expect(planFor(staleCopy, NURSE)?.checkins).toHaveLength(1);
    expect(planFor(readStore(storage).store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Spring 2027", "Summer 2027", "Fall 2027"]);
  });

  it("does not bring back the history of a plan another tab removed", () => {
    const storage = memoryStorage();
    updateStore((store) => putCheckin(store, nurse, checkin("Spring 2027")).store, storage);
    updateStore((store) => removePlan(store, NURSE), storage);
    updateStore((store) => putCheckin(store, nurse, checkin("Fall 2027", "2027-08-20T12:00:00.000Z")).store, storage);
    expect(planFor(readStore(storage).store, NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2027"]);
  });

  it("finds the previous check-in for a different term", () => {
    const history = [checkin("Fall 2026"), checkin("Spring 2027")];
    expect(previousCheckin(history, "Spring 2027")?.term).toBe("Fall 2026");
    expect(previousCheckin(history, "Fall 2027")?.term).toBe("Spring 2027");
    expect(previousCheckin([checkin("Fall 2026")], " fall  2026")).toBeNull();
    expect(previousCheckin([], "Fall 2026")).toBeNull();
  });
});
