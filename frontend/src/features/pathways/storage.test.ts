import { describe, expect, it } from "vitest";
import { emptyProfile } from "../character/model";
import { clearPlan, loadPlan, MAX_CHECKINS, parsePlan, PLAN_KEY, previousCheckin, savePlan, withCheckin, withProfile, type SavedCheckin, type SavedPlan } from "./storage";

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

const plan: SavedPlan = {
  version: 1, saved_at: "2026-09-01T12:00:00.000Z", soc: "29-1141.00", title: "Registered Nurses", trail_id: "blue",
  study: "public_in_state", target_salary: 80000, life_stage: "college", college_years_completed: 1, checkins: [],
};
const checkin = (term: string, saved = "2026-09-02T12:00:00.000Z"): SavedCheckin => ({
  term, saved_at: saved, load_credits: 15, picks: [{ title: "BIOL 201 Human Anatomy", verdict: "priority" }], schedule: ["BIOL 201 Human Anatomy"],
});

describe("saved plan storage", () => {
  it("round-trips a plan under careerquest.plan.v1", () => {
    const storage = memoryStorage();
    expect(PLAN_KEY).toBe("careerquest.plan.v1");
    expect(savePlan(plan, storage)).toBe(true);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? "{}").soc).toBe("29-1141.00");
    expect(loadPlan(storage)).toEqual(plan);
    clearPlan(storage);
    expect(loadPlan(storage)).toBeNull();
  });

  it("returns null for missing, corrupt, or old data", () => {
    expect(loadPlan(memoryStorage())).toBeNull();
    expect(loadPlan(memoryStorage({ [PLAN_KEY]: "{not json" }))).toBeNull();
    expect(loadPlan(memoryStorage({ [PLAN_KEY]: JSON.stringify({ ...plan, version: 0 }) }))).toBeNull();
    expect(loadPlan(memoryStorage({ [PLAN_KEY]: JSON.stringify([plan]) }))).toBeNull();
    expect(parsePlan({ ...plan, trail_id: "red" })).toBeNull();
    expect(parsePlan({ ...plan, study: "abroad" })).toBeNull();
    expect(parsePlan({ ...plan, life_stage: "toString" })).toBeNull();
    expect(parsePlan({ ...plan, saved_at: "yesterday-ish" })).toBeNull();
    expect(parsePlan(null)).toBeNull();
  });

  it("never throws when the browser blocks storage", () => {
    expect(loadPlan(brokenStorage)).toBeNull();
    expect(savePlan(plan, brokenStorage)).toBe(false);
    expect(() => clearPlan(brokenStorage)).not.toThrow();
    expect(loadPlan(null)).toBeNull();
    expect(savePlan(plan, null)).toBe(false);
  });

  it("repairs what it can and drops what it cannot trust", () => {
    const parsed = parsePlan({
      ...plan, college_years_completed: 40, target_salary: -5, extra: "ignored",
      checkins: [checkin("Fall 2026"), { term: "", saved_at: "x" }, { ...checkin("Spring 2027"), picks: [{ title: "A", verdict: "great" }], load_credits: 99 }],
      profile: { name: "not a profile" },
    });
    expect(parsed?.college_years_completed).toBe(8);
    expect(parsed?.target_salary).toBeUndefined();
    expect(parsed?.checkins.map((item) => item.term)).toEqual(["Fall 2026", "Spring 2027"]);
    expect(parsed?.checkins[1].picks).toEqual([]);
    expect(parsed?.checkins[1].load_credits).toBe(24);
    expect(parsed?.profile).toBeUndefined();
    expect(parsed && "extra" in parsed).toBe(false);
  });

  it("keeps a profile only when it is an approved character", () => {
    const approved = { ...emptyProfile(), name: "Maya", life_stage: "college" as const, approval_status: "approved" as const };
    expect(withProfile(plan, approved).profile?.name).toBe("Maya");
    expect(parsePlan(JSON.parse(JSON.stringify(withProfile(plan, approved))))?.profile?.name).toBe("Maya");
    expect("profile" in withProfile(withProfile(plan, approved), null)).toBe(false);
    expect("profile" in withProfile(plan, { ...approved, approval_status: "draft" })).toBe(false);
    expect(parsePlan({ ...plan, profile: { ...approved, approval_status: "draft" } })?.profile).toBeUndefined();
  });

  it("adds check-ins, replaces the same term, and caps the history", () => {
    const once = withCheckin(plan, checkin("Fall 2026"));
    const twice = withCheckin(once, { ...checkin("fall 2026 ", "2026-09-05T12:00:00.000Z"), schedule: ["CHEM 110"] });
    expect(twice.checkins).toHaveLength(1);
    expect(twice.checkins[0].schedule).toEqual(["CHEM 110"]);
    expect(twice.saved_at).toBe("2026-09-05T12:00:00.000Z");
    let many = plan;
    for (let index = 0; index < MAX_CHECKINS + 3; index++) many = withCheckin(many, checkin(`Term ${index}`));
    expect(many.checkins).toHaveLength(MAX_CHECKINS);
    expect(many.checkins[0].term).toBe("Term 3");
    expect(plan.checkins).toHaveLength(0);
  });

  it("finds the previous check-in for a different term", () => {
    const history = [checkin("Fall 2026"), checkin("Spring 2027")];
    expect(previousCheckin(history, "Spring 2027")?.term).toBe("Fall 2026");
    expect(previousCheckin(history, "Fall 2027")?.term).toBe("Spring 2027");
    expect(previousCheckin([checkin("Fall 2026")], " fall 2026")).toBeNull();
    expect(previousCheckin([], "Fall 2026")).toBeNull();
  });
});
