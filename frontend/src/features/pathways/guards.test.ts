import { describe, expect, it } from "vitest";
import { attempt, isKey, isRecord, RATING_IDS, readAdvisor, readCourseAdvice, readCourseList, readDestinations, readTrails, ShapeError } from "./guards";
import { blueTrail, courseAdvice, courseList, destinationsResponse, nurseCard, trailsResponse } from "./testData";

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
      for (const read of [readDestinations, readTrails, readAdvisor, readCourseList, readCourseAdvice]) {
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
  });
});
