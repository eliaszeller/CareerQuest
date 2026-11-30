import { describe, expect, it } from "vitest";
import { attempt, isGrade, isKey, isRecord, RATING_IDS, readAdvisor, readAsk, readChat, readCourseAdvice, readCourseList, readDestinations, readTrails, ShapeError } from "./guards";
import { aboutJob, blueTrail, chatCrisis, chatFromModel, chatFromPlan, courseAdvice, courseList, destinationsResponse, lawyerCard, milestones, nurseCard, trailsResponse } from "./testData";

const advisor = {
  recommended_trail: "blue", generated_by: "template", model: null,
  facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
  points: [{ text: "Blue is the standard route.", facts: ["F1"] }],
};
/** The path a reader complains about, or "ok" when it accepts the value. */
function complaint(read: (value: unknown) => unknown, value: unknown): string {
  try { read(value); return "ok"; }
  catch (reason) { return reason instanceof ShapeError ? reason.message : `threw ${String(reason)}`; }
}

describe("shape guards", () => {
  it("accept contract-shaped replies unchanged", () => {
    expect(readDestinations(destinationsResponse)).toEqual(destinationsResponse);
    expect(readTrails(trailsResponse)).toEqual(trailsResponse);
    expect(readAdvisor(advisor)).toEqual(advisor);
    expect(readCourseList(courseList)).toEqual(courseList);
    expect(readCourseAdvice(courseAdvice)).toEqual(courseAdvice);
    for (const reply of [chatFromPlan, chatFromModel, chatCrisis]) expect(readChat(reply)).toEqual(reply);
    expect(readDestinations({ ...destinationsResponse, results: [lawyerCard] }).results[0].over_limit).toBe(true);
  });

  it("read a reply from a backend without the version 2 fields, and show less instead of failing", () => {
    // What the first version of the API sent: no effort rank, milestones, about block, skipped list or "ask".
    const { over_limit: _over, ...oldCard } = nurseCard;
    void _over;
    const { years_to_full_pay: _full, effort_rank: _rank, credits_total: _total, credits_per_term: _term, milestones: _steps, ...oldTrail } = blueTrail;
    void _full; void _rank; void _total; void _term; void _steps;
    const oldCosts = blueTrail.costs.map(({ living_counted: _counted, ...cost }) => { void _counted; return cost; });
    const { about: _about, ...oldTrails } = trailsResponse;
    void _about;
    const read = readTrails({ ...oldTrails, occupation: oldCard, trails: [{ ...oldTrail, costs: oldCosts }] });
    expect(read.occupation.over_limit).toBe(false);
    expect(read.trails[0]).toMatchObject({ years_to_full_pay: null, effort_rank: 1, credits_total: null, credits_per_term: null, milestones: [] });
    // Before living_counted, living costs of 0/0 meant "not counted".
    expect(read.trails[0].costs.map((cost) => cost.living_counted)).toEqual([false, true, true, true]);
    expect(read.about).toEqual({ tasks: [], majors: [], fallbacks: [], guidance_note: "" });
    const { dropped: _dropped, ...oldList } = courseList;
    void _dropped;
    expect(readCourseList(oldList).dropped).toBe(0);
    const oldAdvice = { ...courseAdvice, ask: undefined, advisor_questions: ["Which of these are required?"], schedule: { ids: ["C1"], credits: 4, note: "" } };
    expect(readCourseAdvice(oldAdvice)).toMatchObject({ ask: [], schedule: { skipped: [] } });
    expect("advisor_questions" in readCourseAdvice(oldAdvice)).toBe(false);
  });

  it("check the version 2 fields when they are there", () => {
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, milestones: [{ ...milestones[0], kind: "homework" }] }] })).toContain("trails.trails[0].milestones[0].kind");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, milestones: [{ ...milestones[0], id: "" }] }] })).toContain("trails.trails[0].milestones[0].id");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, milestones: "soon" }] })).toContain("trails.trails[0].milestones");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, credits_total: "120" }] })).toContain("trails.trails[0].credits_total");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, stages: [{ ...blueTrail.stages[0], kind: "nap" }] }] })).toContain("trails.trails[0].stages[0].kind");
    expect(complaint(readTrails, { ...trailsResponse, about: { ...aboutJob, majors: [{ note: "No name" }] } })).toContain("trails.about.majors[0].name");
    expect(complaint(readTrails, { ...trailsResponse, about: { ...aboutJob, fallbacks: [{ title: "Half a card" }] } })).toContain("trails.about.fallbacks[0]");
    expect(complaint(readTrails, { ...trailsResponse, about: "none" })).toContain("trails.about");
    expect(complaint(readCourseAdvice, { ...courseAdvice, ask: [{ who: "advisor" }] })).toContain("advice.ask[0].question");
    expect(complaint(readCourseAdvice, { ...courseAdvice, schedule: { ...courseAdvice.schedule, skipped: [{ why: "No id" }] } })).toContain("advice.schedule.skipped[0].id");
    expect(complaint(readChat, { ...chatFromPlan, sentences: "Yes." })).toContain("chat.sentences");
    expect(complaint(readChat, { ...chatFromPlan, cannot_answer: "no" })).toContain("chat.cannot_answer");
    expect(complaint(readChat, { ...chatFromPlan, generated_by: "template" })).toContain("chat.generated_by");
    expect(complaint(readChat, { ...chatFromPlan, ask: [{ who: "", question: "Who?" }] })).toContain("chat.ask[0].who");
  });

  it("keep one milestone per id, so a tick can only mean one thing", () => {
    const twice = readTrails({ ...trailsResponse, trails: [{ ...blueTrail, milestones: [milestones[0], { ...milestones[1], id: milestones[0].id }, milestones[2]] }] });
    expect(twice.trails[0].milestones.map((item) => item.id)).toEqual([milestones[0].id, milestones[2].id]);
  });

  it("accept the application stage, the student's own school and a chat reply with no model named", () => {
    expect(readTrails(trailsResponse).trails[0].stages[1].kind).toBe("application");
    const mine = { ...blueTrail.costs[1], study: "my_school", label: "Your school" };
    expect(readTrails({ ...trailsResponse, trails: [{ ...blueTrail, costs: [mine] }] }).trails[0].costs[0].study).toBe("my_school");
    const { model: _model, ...noModel } = chatFromPlan;
    void _model;
    expect(readChat(noModel).model).toBeNull();
    expect(readChat({ ...chatFromPlan, sentences: [{ text: "No facts given." }] }).sentences[0].facts).toEqual([]);
  });

  it("treat a missing nullable field as null", () => {
    const { note: _note, ...stage } = blueTrail.stages[0];
    void _note;
    const { salary_check: _check, outlook: _outlook, ...card } = nurseCard;
    void _check; void _outlook;
    const trails = readTrails({ ...trailsResponse, occupation: card, trails: [{ ...blueTrail, stages: [stage] }] });
    expect(trails.trails[0].stages[0].note).toBeNull();
    expect(trails.occupation.salary_check).toBeNull();
    expect(trails.occupation.outlook).toBeNull();
    expect(readDestinations({ ...destinationsResponse, results: [{ ...nurseCard, pay: { median: 94000, top_coded: false, source: "bls" } }] }).results[0].pay)
      .toEqual({ p10: null, p25: null, median: 94000, p75: null, p90: null, top_coded: false, source: "bls", year: null });
    expect(readCourseList({ ...courseList, courses: [{ id: "C1", title: "Human Anatomy", required: false }] }).courses[0])
      .toEqual({ id: "C1", code: null, title: "Human Anatomy", credits: null, details: null, required: false });
    const { model: _model, ...noModel } = advisor;
    void _model;
    expect(readAdvisor(noModel).model).toBeNull();
  });

  it("copy only the fields the contract names", () => {
    const read = readDestinations({ ...destinationsResponse, debug: true, results: [{ ...nurseCard, internal_rank: 3 }] });
    expect("debug" in read).toBe(false);
    expect("internal_rank" in read.results[0]).toBe(false);
  });

  it("reject replies that are not objects at all", () => {
    for (const value of [{}, null, undefined, [], "ok", 42, "<html>proxy login</html>"]) {
      for (const read of [readDestinations, readTrails, readAdvisor, readCourseList, readCourseAdvice, readChat]) {
        expect(complaint(read, value)).not.toBe("ok");
      }
    }
  });

  it("say which field was wrong", () => {
    expect(complaint(readDestinations, { ...destinationsResponse, results: "none" })).toContain("destinations.results");
    expect(complaint(readDestinations, { ...destinationsResponse, results: [nurseCard, { ...nurseCard, fit: null }] })).toContain("destinations.results[1].fit");
    expect(complaint(readDestinations, { ...destinationsResponse, source: undefined })).toContain("destinations.source");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, costs: [{ ...blueTrail.costs[0], tuition: { low: "0", high: 0 } }] }] })).toContain("trails.trails[0].costs[0].tuition.low");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, stages: undefined }] })).toContain("trails.trails[0].stages");
    expect(complaint(readTrails, { ...trailsResponse, occupation: { ...nurseCard, soc: "" } })).toContain("trails.occupation.soc");
    expect(complaint(readAdvisor, { ...advisor, points: undefined })).toContain("advisor.points");
    expect(complaint(readAdvisor, { ...advisor, points: [{ text: "No facts" }] })).toContain("advisor.points[0].facts");
    expect(complaint(readCourseAdvice, { ...courseAdvice, picks: undefined })).toContain("advice.picks");
    expect(complaint(readCourseAdvice, { ...courseAdvice, schedule: { ids: "C1", credits: 3, note: "" } })).toContain("advice.schedule.ids");
    expect(complaint(readCourseList, { ...courseList, courses: [{ ...courseList.courses[0], required: "yes" }] })).toContain("courses.courses[0].required");
  });

  it("reject values the screens would look up and not find", () => {
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, rating: "purple" }] })).toContain("trails.trails[0].rating");
    expect(complaint(readTrails, { ...trailsResponse, trails: [{ ...blueTrail, id: "toString" }] })).toContain("trails.trails[0].id");
    expect(complaint(readAdvisor, { ...advisor, recommended_trail: "Blue" })).toContain("advisor.recommended_trail");
    expect(complaint(readCourseAdvice, { ...courseAdvice, picks: [{ ...courseAdvice.picks[0], verdict: "great" }] })).toContain("advice.picks[0].verdict");
    expect(complaint(readCourseList, { ...courseList, method: "guesswork" })).toContain("courses.method");
    expect(complaint(readDestinations, { ...destinationsResponse, results: [{ ...nurseCard, pay: { ...nurseCard.pay, median: Number.NaN } }] })).toContain("pay.median");
  });

  it("offer small checks for stored data", () => {
    expect(attempt(readCourseAdvice, courseAdvice)).toEqual(courseAdvice);
    expect(attempt(readCourseAdvice, { picks: 1 })).toBeNull();
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isKey(RATING_IDS, "green")).toBe(true);
    expect(isKey(RATING_IDS, "constructor")).toBe(false);
    expect(isKey(RATING_IDS, 3)).toBe(false);
    expect([9, 10, 11, 12].every(isGrade)).toBe(true);
    expect([8, 13, "11", null, 11.5].some(isGrade)).toBe(false);
    expect(readAsk({ who: "financial aid office", question: "What is my net price?", extra: 1 })).toEqual({ who: "financial aid office", question: "What is my net price?" });
    expect(readAsk({ who: "financial aid office" })).toBeNull();
  });
});
