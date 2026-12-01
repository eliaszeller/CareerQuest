import { describe, expect, it } from "vitest";
import { emptyProfile } from "./features/character/model";
import { courseAdvice, courseList } from "./features/pathways/testData";
import { clearSession, emptySessionState, parseSession, readSession, SESSION_KEY, writeSession, type SessionState } from "./session";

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

function inProgress(): SessionState {
  return {
    ...emptySessionState(),
    quick: { name: "Maya", stage: "college", grade: null, collegeYear: 1, credits: "32", interests: "biology, helping people" },
    profile: { ...emptyProfile(), name: "Maya", life_stage: "college", goal: "Help people.", approval_status: "approved" },
    builderDraft: { ...emptyProfile(), name: "Maya L.", life_stage: "college" }, builderStep: 2, builderReturn: "/plan",
    remember: true, surveyReturn: "/destination", selectedCareer: "Healthcare",
    survey: { answers: { q01: 4, q02: null }, step: 1, result: null },
    prefs: { query: "nurse", field: "Healthcare", salary: "80k", maxEducation: "bachelors", picked: "29-1141.00" },
    destination: { soc: "29-1141.00", title: "Registered Nurses" }, study: "my_school", living: "home", customTuition: 9500, grade: null,
    yearsChoice: 2, creditsChoice: 64, trailId: "blue", preference: "cheapest",
    checkin: { term: "Spring 2027", text: "BIOL 201 Human Anatomy 4 credits", courses: courseList.courses, completed: "BIOL 101", load: 12, loadUnit: "credits", advice: courseAdvice, advisedCourses: courseList.courses },
    milestonesDone: ["class-prereqs", "money-fafsa"], shortlist: ["29-1141.00", "23-1011.00"], doubts: true,
  };
}

describe("work in progress kept in sessionStorage", () => {
  it("uses its own key and gives back exactly what was written", () => {
    const storage = memoryStorage();
    const state = inProgress();
    expect(SESSION_KEY).toBe("careerquest.session.v1");
    expect(writeSession(state, storage)).toBe(true);
    expect(readSession(storage)).toEqual(state);
    clearSession(storage);
    expect(readSession(storage)).toBeNull();
  });

  it("starts with nothing chosen for the student", () => {
    const state = emptySessionState();
    expect(state.prefs).toEqual({ query: "", field: null, salary: "", maxEducation: null, picked: null });
    expect(state.quick).toEqual({ name: "", stage: null, grade: null, collegeYear: null, credits: "", interests: "" });
    expect(state.profile.approval_status).toBe("draft");
    expect(state.builderDraft).toBeNull();
    expect(state.living).toBe("campus");
    expect([state.customTuition, state.grade, state.yearsChoice, state.creditsChoice]).toEqual([null, null, null, null]);
    expect([state.milestonesDone, state.shortlist, state.doubts]).toEqual([[], [], false]);
    expect(state.preference).toBeNull();
    expect(state.destination).toBeNull();
    expect(state.trailId).toBeNull();
    expect(state.remember).toBe(false);
  });

  it("returns null when there is nothing usable", () => {
    expect(readSession(memoryStorage())).toBeNull();
    expect(readSession(memoryStorage({ [SESSION_KEY]: "{broken" }))).toBeNull();
    expect(readSession(memoryStorage({ [SESSION_KEY]: "[]" }))).toBeNull();
    expect(readSession(memoryStorage({ [SESSION_KEY]: "null" }))).toBeNull();
    expect(readSession(brokenStorage)).toBeNull();
    expect(readSession(null)).toBeNull();
    expect(writeSession(inProgress(), brokenStorage)).toBe(false);
    expect(writeSession(inProgress(), null)).toBe(false);
    expect(() => clearSession(brokenStorage)).not.toThrow();
  });

  it("falls back field by field instead of trusting odd values", () => {
    const parsed = parseSession({
      ...inProgress(), quick: { name: 7, stage: "retired", grade: 13, collegeYear: 9, credits: 40, interests: ["x"] },
      profile: { name: "not a profile" }, builderDraft: "draft", builderReturn: "/survey", builderStep: 9, remember: "yes", surveyReturn: "/survey", selectedCareer: 7,
      survey: { answers: { q01: 9, q02: 3, drop: 2, __proto__: 1 }, step: 12, result: { careers: "none" } },
      prefs: { mode: "certain", query: 5, field: "Astrology", salary: "x".repeat(100), maxEducation: "phd", priorities: ["Income", "Fame", "Stability", "Learning", "Creativity"], picked: 3 },
      study: "abroad", living: "tent", customTuition: -1, grade: 8, yearsChoice: 40, creditsChoice: "sixty", trailId: "red", preference: "luckiest",
      milestonesDone: ["class-prereqs", "", 4, "class-prereqs", "x".repeat(81)], shortlist: ["29-1141.00", "<script>", 7, "29-1141.00", "23-1011.00", "13-1111.00", "47-2111.00"], doubts: "yes",
      checkin: { term: 5, text: null, courses: [{ id: "C1", title: "Kept", required: false }, { title: "No id" }, "junk"], completed: {}, load: "15", loadUnit: "furlongs", advice: { picks: "none" }, advisedCourses: courseList.courses },
    });
    expect(parsed).not.toBeNull();
    const state = parsed as SessionState;
    expect(state.quick).toEqual({ name: "", stage: null, grade: null, collegeYear: null, credits: "", interests: "" });
    expect(state.profile.name).toBe("");
    expect(state.builderDraft).toBeNull();
    expect(state.builderReturn).toBe("/destination");
    expect(state.builderStep).toBe(0);
    expect(state.remember).toBe(false);
    expect(state.surveyReturn).toBe("/");
    expect(state.selectedCareer).toBeNull();
    expect(state.survey).toEqual({ answers: { q02: 3 }, step: 0, result: null });
    expect(state.prefs).toEqual({ query: "", field: null, salary: "x".repeat(40), maxEducation: null, picked: null });
    expect(state.study).toBe("public_in_state");
    expect([state.living, state.customTuition, state.grade]).toEqual(["campus", null, null]);
    expect(state.yearsChoice).toBeNull();
    expect(state.creditsChoice).toBeNull();
    expect(state.trailId).toBeNull();
    expect(state.preference).toBeNull();
    expect(state.milestonesDone).toEqual(["class-prereqs"]);
    expect(state.shortlist).toEqual(["29-1141.00", "23-1011.00", "13-1111.00"]);
    expect(state.doubts).toBe(false);
    expect(state.checkin.courses).toEqual([{ id: "C1", code: null, title: "Kept", credits: null, details: null, required: false }]);
    expect(state.checkin.text).toBe("");
    expect(state.checkin.completed).toBe("");
    expect([state.checkin.load, state.checkin.loadUnit]).toEqual([15, "credits"]);
    expect(state.checkin.advice).toBeNull();
    expect(state.checkin.advisedCourses).toEqual([]);
  });

  it("drops a trail, check-in and ticks that have no career to belong to", () => {
    const state = parseSession({ ...inProgress(), destination: null }) as SessionState;
    expect(state.destination).toBeNull();
    expect(state.trailId).toBeNull();
    expect(state.checkin.text).toBe("");
    expect(state.milestonesDone).toEqual([]);
    expect(state.doubts).toBe(false);
    expect(state.prefs.query).toBe("nurse");
    // The shortlist is about careers in general, so it does not need a chosen one.
    expect(state.shortlist).toEqual(["29-1141.00", "23-1011.00"]);
  });

  it("reads a session written before the quick start existed", () => {
    // The previous version kept an unconfirmed character in `profile`, the load as `loadCredits` and roadmap ticks.
    const old = {
      profile: { ...emptyProfile(), name: "Maya", life_stage: "college" }, builderStep: 1, remember: false, survey: { answers: {}, step: 0, result: null }, surveyReturn: "/",
      selectedCareer: null, prefs: { mode: "know", query: "nurse", field: null, salary: "", maxEducation: null, priorities: ["Income"], picked: null },
      destination: { soc: "29-1141.00", title: "Registered Nurses" }, study: "public_in_state", yearsChoice: 2, trailId: "blue", preference: null,
      checkin: { term: "Spring 2027", text: "", courses: courseList.courses, completed: "", loadCredits: 12, advice: null, advisedCourses: [] }, roadmapDone: ["0-1"],
    };
    const state = parseSession(old) as SessionState;
    expect(state.profile.name).toBe("");
    expect(state.builderDraft?.name).toBe("Maya");
    expect(state.yearsChoice).toBe(2);
    expect(state.checkin).toMatchObject({ load: 12, loadUnit: "credits", courses: courseList.courses });
    expect(state.prefs).toEqual({ query: "nurse", field: null, salary: "", maxEducation: null, picked: null });
    expect(Object.keys(state)).not.toContain("roadmapDone");
  });

  it("keeps credits as the single source for years, and my school only with its tuition", () => {
    const state = parseSession({ ...inProgress(), creditsChoice: 95, yearsChoice: 1 }) as SessionState;
    expect([state.creditsChoice, state.yearsChoice]).toEqual([95, 3]);
    expect((parseSession({ ...inProgress(), customTuition: null }) as SessionState).study).toBe("public_in_state");
    expect((parseSession({ ...inProgress(), grade: 11 }) as SessionState).grade).toBe(11);
  });

  it("keeps a finished survey only when its result is complete", () => {
    const result = {
      version: "careerquest-survey-1.2", answered_count: 28, not_sure_count: 2, has_direction: true, note: "",
      careers: [{ category: "Healthcare", score: 0.8, answered_items: 3, reasons: ["You like helping people."] }, { category: "Law", score: null, answered_items: 0, reasons: [] }],
      learning: [{ question_id: "q21", text: "I learn best by doing.", response: 4 }], location: [{ question_id: "q26", text: "I want to stay near home.", response: null }],
      work_style: [{ question_id: "q35", text: "After a demanding day, what usually helps you recharge?", response: 2 }],
    };
    const survey = { answers: { q01: 5, q35: 2 }, step: 6, result };
    expect((parseSession({ ...inProgress(), survey }) as SessionState).survey).toEqual(survey);
    for (const broken of [{ ...result, version: "2" }, { ...result, careers: [{ ...result.careers[0], category: "Wizardry" }] }, { ...result, learning: undefined }, { ...result, work_style: undefined }, { ...result, version: "careerquest-survey-1.1" }, { ...result, careers: [] }]) {
      expect((parseSession({ ...inProgress(), survey: { ...survey, result: broken } }) as SessionState).survey.result).toBeNull();
    }
  });

  it("drops an either/or answer past its options and a step past the last section", () => {
    const restored = (parseSession({ ...inProgress(), survey: { answers: { q01: 5, q35: 2, q36: 3 }, step: 7, result: null } }) as SessionState).survey;
    expect(restored.answers).toEqual({ q01: 5, q35: 2 });
    expect(restored.step).toBe(0);
  });
});
