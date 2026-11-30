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
    profile: { ...emptyProfile(), name: "Maya", life_stage: "college", goal: "Help people." },
    builderStep: 2, remember: true, surveyReturn: "/destination", selectedCareer: "Healthcare",
    survey: { answers: { q01: 4, q02: null }, step: 1, result: null },
    prefs: { mode: "know", query: "nurse", field: "Healthcare", salary: "80k", maxEducation: "bachelors", priorities: ["Stability", "Income"], picked: "29-1141.00" },
    destination: { soc: "29-1141.00", title: "Registered Nurses" }, study: "private_nonprofit", yearsChoice: 2, trailId: "blue", preference: "cheapest",
    checkin: { term: "Spring 2027", text: "BIOL 201 Human Anatomy 4 credits", courses: courseList.courses, completed: "BIOL 101", loadCredits: 12, advice: courseAdvice, advisedCourses: courseList.courses },
    roadmapDone: ["0-1", "2-0"],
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
    expect(state.prefs.priorities).toEqual([]);
    expect(state.prefs.picked).toBeNull();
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
      ...inProgress(), profile: { name: "not a profile" }, builderStep: 9, remember: "yes", surveyReturn: "/survey", selectedCareer: 7,
      survey: { answers: { q01: 9, q02: 3, drop: 2, __proto__: 1 }, step: 12, result: { careers: "none" } },
      prefs: { mode: "certain", query: 5, field: "Astrology", salary: "x".repeat(100), maxEducation: "phd", priorities: ["Income", "Fame", "Stability", "Learning", "Creativity"], picked: 3 },
      study: "abroad", yearsChoice: 40, trailId: "red", preference: "luckiest", roadmapDone: ["0-1", "<script>", 4, "12-1"],
      checkin: { term: 5, text: null, courses: [{ id: "C1", title: "Kept", required: false }, { title: "No id" }, "junk"], completed: {}, loadCredits: "15", advice: { picks: "none" }, advisedCourses: courseList.courses },
    });
    expect(parsed).not.toBeNull();
    const state = parsed as SessionState;
    expect(state.profile.name).toBe("");
    expect(state.builderStep).toBe(0);
    expect(state.remember).toBe(false);
    expect(state.surveyReturn).toBe("/");
    expect(state.selectedCareer).toBeNull();
    expect(state.survey).toEqual({ answers: { q02: 3 }, step: 0, result: null });
    expect(state.prefs).toEqual({ mode: "idea", query: "", field: null, salary: "x".repeat(40), maxEducation: null, priorities: ["Stability", "Creativity", "Income"], picked: null });
    expect(state.study).toBe("public_in_state");
    expect(state.yearsChoice).toBeNull();
    expect(state.trailId).toBeNull();
    expect(state.preference).toBeNull();
    expect(state.roadmapDone).toEqual([]);
    expect(state.checkin.courses).toEqual([{ id: "C1", code: null, title: "Kept", credits: null, details: null, required: false }]);
    expect(state.checkin.text).toBe("");
    expect(state.checkin.completed).toBe("");
    expect(state.checkin.loadCredits).toBe(15);
    expect(state.checkin.advice).toBeNull();
    expect(state.checkin.advisedCourses).toEqual([]);
  });

  it("drops a trail, check-in and ticks that have no career to belong to", () => {
    const state = parseSession({ ...inProgress(), destination: null }) as SessionState;
    expect(state.destination).toBeNull();
    expect(state.trailId).toBeNull();
    expect(state.checkin.text).toBe("");
    expect(state.roadmapDone).toEqual([]);
    expect(state.prefs.query).toBe("nurse");
  });

  it("keeps a finished survey only when its result is complete", () => {
    const result = {
      version: "careerquest-survey-1.0", answered_count: 28, not_sure_count: 2, has_direction: true,
      careers: [{ category: "Healthcare", score: 0.8, answered_items: 3, reasons: ["You like helping people."] }, { category: "Law", score: null, answered_items: 0, reasons: [] }],
      learning: [{ question_id: "q21", text: "I learn best by doing.", response: 4 }], location: [{ question_id: "q26", text: "I want to stay near home.", response: null }],
    };
    const survey = { answers: { q01: 5 }, step: 5, result };
    expect((parseSession({ ...inProgress(), survey }) as SessionState).survey).toEqual(survey);
    for (const broken of [{ ...result, version: "2" }, { ...result, careers: [{ ...result.careers[0], category: "Wizardry" }] }, { ...result, learning: undefined }, { ...result, careers: [] }]) {
      expect((parseSession({ ...inProgress(), survey: { ...survey, result: broken } }) as SessionState).survey.result).toBeNull();
    }
  });
});
