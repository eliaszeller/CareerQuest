import { describe, expect, it } from "vitest";
import { emptyProfile, type CharacterProfile } from "../character/model";
import type { Course, Pay } from "./contract";
import {
  availableStudy, buildProfileText, cleanCourses, costFor, costView, creditTotal, formatK, formatMoneyRange, formatSalaryInput, formatStart, formatYears, medianPay,
  addCourses, fitCourseText, MAX_COURSES, mergeCourses, nextCourseId, parseCompleted, parseSalary, payLadder, profileSkills, SALARY_MAX, SALARY_MIN, salaryProblem,
  sinceLastCheckin, suggestTerm, surveyScores, toPathChoice, toQuestPlan, toSavedCheckin, totalCost,
} from "./model";
import { blueTrail, courseAdvice, courseList, greenTrail, nurseCard, physicianCard } from "./testData";

describe("money, time and salary input", () => {
  it("formats exact figures and ranges", () => {
    expect(formatMoneyRange({ low: 47800, high: 47800 })).toBe("$47,800");
    expect(formatMoneyRange({ low: 21000, high: 30000 })).toBe("$21,000–$30,000");
    expect(formatK(93600)).toBe("$94K");
    expect(formatYears({ low: 4, high: 4 })).toBe("4 years");
    expect(formatYears({ low: 1, high: 1 })).toBe("1 year");
    expect(formatYears({ low: 3, high: 3.5 })).toBe("3–3.5 years");
    expect(formatYears({ low: 0.5, high: 0.5 })).toBe("6 months");
    expect(formatYears({ low: 0, high: 0.25 })).toBe("up to 3 months");
    expect(formatYears({ low: 4, high: 4.25 })).toBe("4–4.25 years");
    expect(formatYears({ low: 0.5, high: 2 })).toBe("6 months–2 years");
    expect(formatStart({ low: 0, high: 0 })).toBe("Right away");
    expect(formatStart({ low: 0, high: 0.5 })).toBe("Within 6 months");
    expect(formatStart({ low: 2.5, high: 3.25 })).toBe("In about 2.5–3.25 years");
  });

  it("reads salary input in the forms students type", () => {
    expect(parseSalary("80000")).toBe(80000);
    expect(parseSalary(" $80,000 ")).toBe(80000);
    expect(parseSalary("80k")).toBe(80000);
    expect(parseSalary("62.5K")).toBe(62500);
    expect(parseSalary("")).toBeUndefined();
    expect(parseSalary("lots")).toBeUndefined();
    expect(parseSalary("12")).toBeUndefined();
    expect(formatSalaryInput("80000")).toBe("80,000");
    expect(formatSalaryInput("lots")).toBe("lots");
  });

  it("accepts a pay target however it is written", () => {
    for (const text of ["80k", "80K", "$80,000", "80000", " 80 000 ", "$80k", "80,000.00", "８００００"]) {
      expect(parseSalary(text)).toBe(80000);
      expect(salaryProblem(text)).toBeNull();
    }
    expect(parseSalary("1000")).toBe(SALARY_MIN);
    expect(parseSalary("2,000,000")).toBe(SALARY_MAX);
    expect(parseSalary("2000k")).toBe(SALARY_MAX);
    expect(salaryProblem("")).toBeNull();
    expect(salaryProblem("   ")).toBeNull();
  });

  it("rejects and explains amounts it will not send", () => {
    const rejected: Array<[string, RegExp]> = [
      ["0", /above zero/], ["0.00", /above zero/], ["-5", /can’t be negative/], ["-80,000", /can’t be negative/],
      ["lots", /numbers only/], ["80K/yr", /numbers only/], ["1e9", /numbers only/], ["1.5m", /numbers only/], ["eighty thousand", /numbers only/], ["80,000 dollars", /numbers only/],
      ["2000001", /up to \$2,000,000/], ["9999999999", /up to \$2,000,000/], ["2001k", /up to \$2,000,000/],
      ["999", /under \$1,000 a year/], ["25", /\$25 an hour, full time, is about \$52,000 a year/],
    ];
    for (const [text, reason] of rejected) {
      expect(parseSalary(text)).toBeUndefined();
      expect(reason.test(salaryProblem(text) ?? "")).toBe(true);
    }
  });
});

describe("repricing a trail by study option", () => {
  it("picks the cost row for the chosen option and totals it", () => {
    expect(costFor(blueTrail, "public_out_of_state")?.tuition.low).toBe(127520);
    expect(totalCost(costFor(blueTrail, "public_in_state")!)).toEqual({ low: 103400, high: 103400 });
    expect(costView(blueTrail, "public_in_state")).toEqual({ tuition: "$47,800", living: "$55,600", total: "$103,400", estimate: false, label: "In-state public", note: null });
    expect(costView(blueTrail, "private_nonprofit")?.total).toBe("$235,600");
  });

  it("shows living at home as not counted, never as $0", () => {
    const view = costView(blueTrail, "community_college_start");
    expect(view?.living).toBe("Not counted");
    expect(view?.total).toBe("$32,200 plus living costs");
    expect(view?.note).toContain("Living at home");
  });

  it("keeps estimates as labelled ranges and reports a missing option", () => {
    expect(costView(greenTrail, "public_in_state")).toMatchObject({ tuition: "$21,000–$30,000", estimate: true });
    expect(costView(greenTrail, "private_nonprofit")).toBeNull();
    // The API sends 0/0 for a route with no school stage. That is "nothing counted", not "$0".
    const zero = { low: 0, high: 0 };
    const paid = { ...blueTrail, costs: [{ study: "public_in_state" as const, label: "In-state public university", tuition: zero, living: zero, estimate: false, note: null }] };
    expect(costView(paid, "public_in_state")).toMatchObject({ tuition: "None counted", living: "Not counted", total: "No school costs counted" });
    expect(availableStudy([greenTrail], "private_nonprofit")).toBe("public_in_state");
    expect(availableStudy([blueTrail, greenTrail], "private_nonprofit")).toBe("private_nonprofit");
    expect(availableStudy([], "private_nonprofit")).toBe("private_nonprofit");
  });
});

describe("pay ladder", () => {
  it("places percentiles and the target between p10 and p90", () => {
    const ladder = payLadder(nurseCard.pay, 80000);
    expect(ladder.drawable).toBe(true);
    expect(ladder.points.map((point) => point.key)).toEqual(["p10", "p25", "median", "p75", "p90"]);
    expect(ladder.points[0].position).toBe(0);
    expect(ladder.points[4].position).toBe(100);
    expect(ladder.points[2].position).toBeCloseTo(40.6, 1);
    expect(ladder.target).toEqual({ value: 80000, position: 20.3, outside: null });
    expect(ladder.points[2].text).toBe("$94K");
  });

  it("pins an out-of-range target to the end and says which side", () => {
    expect(payLadder(nurseCard.pay, 250000).target).toMatchObject({ position: 100, outside: "above" });
    expect(payLadder(nurseCard.pay, 30000).target).toMatchObject({ position: 0, outside: "below" });
    expect(payLadder(nurseCard.pay).target).toBeNull();
  });

  it("handles missing percentiles and top-coded pay", () => {
    const ladder = payLadder(physicianCard.pay, 80000);
    expect(ladder.points.map((point) => point.key)).toEqual(["p10", "p25", "median"]);
    expect(ladder.topCoded).toBe(true);
    expect(ladder.points[2]).toMatchObject({ capped: true, text: "at least $239K", position: 100 });
    expect(ladder.points[0].capped).toBe(false);
    expect(medianPay(physicianCard.pay)).toBe("at least $239K");
    expect(medianPay(nurseCard.pay)).toBe("$94K");
    expect(medianPay(null)).toBe("Pay not available");
  });

  it("does not draw a bar from one figure or none", () => {
    const single: Pay = { p10: null, p25: null, median: 60000, p75: null, p90: null, top_coded: false, source: "postings", year: null };
    expect(payLadder(single, 50000)).toMatchObject({ drawable: false, points: [{ key: "median", position: 50 }] });
    expect(payLadder(null, 50000)).toEqual({ points: [], drawable: false, target: null, topCoded: false });
    expect(medianPay({ p10: null, p25: null, median: null, p75: null, p90: null, top_coded: false, source: "bls", year: null })).toBe("Pay not available");
  });
});

describe("profile and roadmap adapters", () => {
  const profile: CharacterProfile = { ...emptyProfile(), goal: "Help people.", entries: [
    { id: "1", category: "skills", title: "Python", details: "", source: "manual", status: "confirmed", evidence: null },
    { id: "2", category: "skills", title: "python", details: "", source: "manual", status: "confirmed", evidence: null },
    { id: "3", category: "skills", title: "Excel", details: "", source: "resume", status: "suggested", evidence: null },
    { id: "4", category: "experience", title: "Hospital volunteer", details: "Greeted patients.", source: "manual", status: "confirmed", evidence: null },
  ] };

  it("builds profile text and skills from confirmed entries only", () => {
    expect(buildProfileText(profile)).toBe("Help people.\nPython\npython\nHospital volunteer: Greeted patients.");
    expect(profileSkills(profile)).toEqual(["Python"]);
    expect(buildProfileText(emptyProfile())).toBe("");
    expect(buildProfileText(profile, 10)).toHaveLength(10);
  });

  it("sends only the survey categories that have a score", () => {
    expect(surveyScores(null)).toBeUndefined();
    const result = { version: "careerquest-survey-1.0" as const, answered_count: 2, not_sure_count: 0, has_direction: true, learning: [], location: [], careers: [
      { category: "Healthcare" as const, score: 0.8, answered_items: 3, reasons: [] }, { category: "Law" as const, score: null, answered_items: 0, reasons: [] },
    ] };
    expect(surveyScores(result)).toEqual({ Healthcare: 0.8 });
  });

  it("derives the plan the roadmap already understands", () => {
    expect(toQuestPlan("Registered Nurses", blueTrail, "public_in_state", undefined, ["Stability"])).toEqual({
      goal: "Enter a career", role: "Registered Nurses", priorities: ["Stability"], horizon: "3–5 yrs", budget: "$47,800 tuition" });
    expect(toQuestPlan("Registered Nurses", greenTrail, "public_in_state", 80000, []).goal).toBe("Reach a pay goal");
    expect(toQuestPlan("Registered Nurses", greenTrail, "private_nonprofit", 80000, []).budget).toBe("Not sure");
    expect(toQuestPlan("Registered Nurses", null, "public_in_state", undefined, [])).toMatchObject({ horizon: "3–5 yrs", budget: "Not sure" });
    expect(toPathChoice("blue", blueTrail)).toEqual({ id: "blue", label: "Four-year nursing degree" });
    expect(toPathChoice("green", null)).toEqual({ id: "green", label: "Green circle trail" });
  });
});

describe("courses and check-ins", () => {
  const courses: Course[] = courseList.courses;

  it("merges new courses without repeats or clashing ids", () => {
    const merged = mergeCourses(courses, [{ id: "C1", code: "CHEM 110", title: "General Chemistry", credits: 4, details: null, required: false }, { id: "C9", code: "biol 201", title: "human anatomy", credits: null, details: null, required: false }]);
    expect(merged.map((course) => course.id)).toEqual(["C1", "C2", "C3"]);
    expect(merged[2].title).toBe("General Chemistry");
    expect(nextCourseId([])).toBe("C1");
    expect(nextCourseId([{ id: "C7", code: null, title: "x", credits: null, details: null, required: false }, { id: "manual", code: null, title: "y", credits: null, details: null, required: false }])).toBe("C8");
  });

  it("adds nothing when the same list is read twice, and keeps the student's corrections", () => {
    const edited = [{ ...courses[0], title: "Human Anatomy I", required: true }, courses[1]];
    const again = addCourses(edited, courseList.courses);
    expect(again).toMatchObject({ added: 0, repeated: 2, overLimit: 0 });
    expect(again.courses).toEqual(edited);
    const spaced = addCourses(edited, [{ ...courses[0], id: "C7", code: "biol-201", title: "Anatomy" }, { id: "C8", code: null, title: " college  writing ii ", credits: null, details: null, required: false }]);
    expect(spaced).toMatchObject({ added: 0, repeated: 2 });
    const more = addCourses(edited, [{ id: "C1", code: "CHEM 110", title: "General Chemistry", credits: 4, details: null, required: false }, { id: "C2", code: null, title: "   ", credits: null, details: null, required: false }]);
    expect(more).toMatchObject({ added: 1, repeated: 0, overLimit: 0 });
    expect(more.courses[2]).toMatchObject({ id: "C3", code: "CHEM 110" });
  });

  it("says how many courses did not fit in the list", () => {
    const many = Array.from({ length: MAX_COURSES + 5 }, (_, index) => ({ id: `C${index + 1}`, code: `HIST ${100 + index}`, title: `History ${index}`, credits: 3, details: null, required: false }));
    const full = addCourses([], many);
    expect(full.courses).toHaveLength(MAX_COURSES);
    expect(full).toMatchObject({ added: MAX_COURSES, repeated: 0, overLimit: 5 });
    expect(addCourses(full.courses, many)).toMatchObject({ added: 0, repeated: MAX_COURSES, overLimit: 5 });
  });

  it("cuts an over-long paste at a line end and counts what was left out", () => {
    expect(fitCourseText("BIOL 201\nENGL 102", 100)).toEqual({ text: "BIOL 201\nENGL 102", cutCharacters: 0, cutLines: 0 });
    const lines = Array.from({ length: 10 }, (_, index) => `HIST ${100 + index} History ${index}`);
    const text = lines.join("\n");
    const fit = fitCourseText(text, 60);
    expect(fit.text).toBe(lines.slice(0, 3).join("\n"));
    expect(fit.cutLines).toBe(7);
    expect(fit.cutCharacters).toBe(text.length - fit.text.length);
    expect(fit.text.length).toBe(56);
    expect(fitCourseText("x".repeat(50), 20)).toEqual({ text: "x".repeat(20), cutCharacters: 30, cutLines: 1 });
    expect(fitCourseText(`${"x".repeat(20)}\n\n  \nlast`, 20)).toMatchObject({ text: "x".repeat(20), cutLines: 1 });
  });

  it("cleans rows before sending them", () => {
    const blank = { code: null, credits: null, details: null };
    expect(cleanCourses([{ id: "C1", code: " ", title: "  Anatomy ", credits: null, details: "", required: true }, { ...blank, id: "C2", title: "   ", required: false }, { ...blank, id: "C3", title: "Lab", credits: 40, required: false }]))
      .toEqual([{ ...blank, id: "C1", title: "Anatomy", required: true }, { ...blank, id: "C3", title: "Lab", required: false }]);
  });

  it("totals credits only when every course has them", () => {
    expect(creditTotal(courses, ["C1", "C2"])).toBe(7);
    expect(creditTotal([...courses, { id: "C3", code: null, title: "Lab", credits: null, details: null, required: false }], ["C1", "C3"])).toBeNull();
    expect(creditTotal(courses, ["C9"])).toBeNull();
  });

  it("reads completed courses one per line", () => {
    expect(parseCompleted(" BIOL 101 \n\nbiol 101\nENGL 101\r\n")).toEqual(["BIOL 101", "ENGL 101"]);
  });

  it("saves a check-in with course names instead of ids", () => {
    const saved = toSavedCheckin(" Spring 2027 ", 15, courses, courseAdvice, new Date("2026-11-30T10:00:00.000Z"));
    expect(saved).toEqual({ term: "Spring 2027", saved_at: "2026-11-30T10:00:00.000Z", load_credits: 15,
      picks: [{ title: "BIOL 201 Human Anatomy", verdict: "priority" }, { title: "ENGL 102 College Writing II", verdict: "required" }],
      schedule: ["ENGL 102 College Writing II", "BIOL 201 Human Anatomy"] });
  });

  it("summarises the last check-in and suggests the next term", () => {
    const previous = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy", "ENGL 102 College Writing II"] };
    expect(sinceLastCheckin(previous, [])[0]).toContain("you planned 2 courses at about 15 credits");
    expect(sinceLastCheckin(previous, [])[1]).toContain("add them to your completed courses");
    expect(sinceLastCheckin(previous, ["biol 201 human anatomy"])[1]).toBe("1 of those is now in your completed list.");
    expect(suggestTerm(new Date(2026, 10, 30))).toBe("Spring 2027");
    expect(suggestTerm(new Date(2026, 3, 1))).toBe("Fall 2026");
    expect(suggestTerm(new Date(2027, 0, 15))).toBe("Spring 2027");
  });
});
