import { describe, expect, it } from "vitest";
import { emptyProfile, type CharacterProfile } from "../character/model";
import type { Course, Pay } from "./contract";
import {
  availableStudy, buildProfileText, carriedOver, clampLoad, cleanCourses, compareRows, costFor, costView, creditProgress, creditsFromYears, creditTotal, effortLabel,
  formatK, formatLoad, formatMoneyRange, formatSalaryInput, formatStart, formatYears, loadUnitFor, medianPay, milestoneCheckin, milestonesDone, nextMilestones,
  addCourses, fitCourseText, MAX_COURSES, mergeCourses, nextCourseId, orderTrails, parseCompleted, parseSalary, payLadder, pricedFor, profileSkills, progressSentences,
  SALARY_MAX, SALARY_MIN, salaryProblem, sinceLastCheckin, standardTrail, suggestTerm, surveyScores, toggleMilestone, toggleShortlist, toSavedCheckin, totalCost, yearsFromCredits,
} from "./model";
import { blueTrail, courseAdvice, courseList, greenTrail, lawyerCard, milestones, nurseCard, physicianCard } from "./testData";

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
    expect(view?.total).toBe("$32,200, living costs not counted");
    expect(view?.note).toContain("Living at home");
  });

  it("keeps estimates as labelled ranges and reports a missing option", () => {
    expect(costView(greenTrail, "public_in_state")).toMatchObject({ tuition: "$21,000–$30,000", estimate: true });
    expect(costView(greenTrail, "private_nonprofit")).toBeNull();
    // The API sends 0/0 for a route with no school stage. That is "nothing counted", not "$0".
    const zero = { low: 0, high: 0 };
    const paid = { ...blueTrail, costs: [{ study: "public_in_state" as const, label: "In-state public university", tuition: zero, living: zero, living_counted: false, estimate: false, note: null }] };
    expect(costView(paid, "public_in_state")).toMatchObject({ tuition: "None counted", living: "Not counted", total: "No school costs counted" });
    expect(availableStudy([greenTrail], "private_nonprofit")).toBe("public_in_state");
    expect(availableStudy([blueTrail, greenTrail], "private_nonprofit")).toBe("private_nonprofit");
    expect(availableStudy([], "private_nonprofit")).toBe("private_nonprofit");
  });

  it("goes by living_counted, not by the amount, and prices the student's own school", () => {
    // Living at home: the amount is 0/0 and the flag says it was left out.
    const home = { ...blueTrail, costs: blueTrail.costs.map((cost) => ({ ...cost, living: { low: 0, high: 0 }, living_counted: false })) };
    expect(costView(home, "public_in_state")).toMatchObject({ tuition: "$47,800", living: "Not counted", total: "$47,800, living costs not counted" });
    const mine = { ...blueTrail, costs: [...blueTrail.costs, { study: "my_school" as const, label: "Your school", tuition: { low: 36000, high: 36000 }, living: { low: 55600, high: 55600 }, living_counted: true, estimate: false, note: null }] };
    expect(costView(mine, "my_school")).toMatchObject({ tuition: "$36,000", total: "$91,600" });
    expect(availableStudy([blueTrail], "my_school")).toBe("public_in_state");
    expect(availableStudy([mine], "my_school")).toBe("my_school");
  });

  it("says what the prices are based on in one line", () => {
    const base = { study: "public_in_state" as const, living: "campus" as const, lifeStage: "college" as const, grade: null, years: 2, credits: null, customTuition: null };
    expect(pricedFor(base)).toBe("in-state public, living on campus, 2 years of college done");
    expect(pricedFor({ ...base, credits: 64, living: "home" })).toBe("in-state public, living at home, 64 college credits done");
    expect(pricedFor({ ...base, years: 0, study: "community_college_start" })).toBe("starting at a community college, living on campus, no college finished yet");
    expect(pricedFor({ ...base, lifeStage: "high_school", grade: 11, years: 0 })).toBe("in-state public, living on campus, in grade 11");
    expect(pricedFor({ ...base, study: "my_school", customTuition: 9500, years: 1 })).toBe("my school at $9,500 a year, living on campus, 1 year of college done");
  });
});

describe("trails in order", () => {
  it("puts the least demanding trail first and names where each one sits", () => {
    const black = { ...blueTrail, id: "black" as const, rating: "black" as const, effort_rank: 3 };
    const trails = [black, blueTrail, greenTrail];
    expect(orderTrails(trails).map((trail) => trail.id)).toEqual(["green", "blue", "black"]);
    expect(effortLabel(greenTrail, trails)).toBe("The least demanding of these trails");
    expect(effortLabel(blueTrail, trails)).toBe("In between on how much it asks of you");
    expect(effortLabel(black, trails)).toBe("The most demanding of these trails");
  });

  it("goes by effort_rank, not by colour, and says nothing when trails ask the same", () => {
    // A green trail is not always the easiest: here it is ranked above blue.
    const hardGreen = { ...greenTrail, effort_rank: 2 };
    const easyBlue = { ...blueTrail, effort_rank: 1 };
    expect(orderTrails([hardGreen, easyBlue]).map((trail) => trail.id)).toEqual(["blue", "green"]);
    expect(effortLabel(easyBlue, [hardGreen, easyBlue])).toBe("The least demanding of these trails");
    const level = [{ ...greenTrail, effort_rank: 1 }, { ...blueTrail, effort_rank: 1 }];
    expect(orderTrails(level).map((trail) => trail.id)).toEqual(["green", "blue"]);
    expect(effortLabel(level[0], level)).toBeNull();
    expect(effortLabel(blueTrail, [blueTrail])).toBeNull();
    const shared = [{ ...greenTrail, effort_rank: 1 }, { ...blueTrail, effort_rank: 1 }, { ...blueTrail, id: "black" as const, rating: "black" as const, effort_rank: 2 }];
    expect(effortLabel(shared[0], shared)).toBe("Among the least demanding of these trails");
  });
});

describe("progress through a trail's credits", () => {
  it("works out percent complete, credits left and terms left at the usual load", () => {
    expect(creditProgress(60, 120, 15, 15)).toEqual({ completed: 60, total: 120, remaining: 60, percent: 50, termsLeft: 4, termsAtTrailPace: 4, pace: "on_pace" });
    expect(creditProgress(32, 120, 15, 12)).toMatchObject({ percent: 26, remaining: 88, termsLeft: 8, termsAtTrailPace: 6, pace: "behind" });
    expect(creditProgress(92, 120, 15, 18)).toMatchObject({ percent: 76, remaining: 28, termsLeft: 2, termsAtTrailPace: 2, pace: "ahead" });
  });

  it("never rounds up to done, and stops at the total", () => {
    expect(creditProgress(119, 120, 15, 15)).toMatchObject({ percent: 99, remaining: 1, termsLeft: 1 });
    expect(creditProgress(130, 120, 15, 15)).toMatchObject({ completed: 120, percent: 100, remaining: 0, termsLeft: 0, pace: null });
    expect(creditProgress(-5, 120, 15, 15)).toMatchObject({ completed: 0, percent: 0, remaining: 120 });
  });

  it("has nothing to say without a credit total or a credit count", () => {
    expect(creditProgress(30, null, 15, 15)).toBeNull();
    expect(creditProgress(null, 120, 15, 15)).toBeNull();
    expect(creditProgress(30, 0, 15, 15)).toBeNull();
    expect(creditProgress(30, Number.NaN, 15, 15)).toBeNull();
  });

  it("leaves pace and terms out when a load is unknown", () => {
    expect(creditProgress(30, 120, null, 15)).toMatchObject({ termsLeft: 6, termsAtTrailPace: null, pace: null });
    expect(creditProgress(30, 120, 15, null)).toMatchObject({ termsLeft: null, termsAtTrailPace: 6, pace: null });
    expect(creditProgress(30, 120, 15, 0)).toMatchObject({ termsLeft: null, pace: null });
  });

  it("derives years from credits at 30 a year, counting whole years only", () => {
    expect([0, 29, 30, 59, 60, 119, 120, 500].map(yearsFromCredits)).toEqual([0, 0, 1, 1, 2, 3, 4, 8]);
    expect([0, 2, 9].map(creditsFromYears)).toEqual([0, 60, 240]);
  });

  it("puts the progress in words, and says 'about' when the credits are a guess from years", () => {
    const behind = creditProgress(32, 120, 15, 12)!;
    expect(progressSentences(behind, 12, 15, false)).toEqual([
      "26% of this trail’s 120 credits done: 32 finished, 88 to go.",
      "At your usual 12 credits a term, that is 8 more terms.",
      "Not on pace: this trail assumes 15 credits a term and you usually take 12, which adds 2 terms.",
    ]);
    const steady = creditProgress(60, 120, 15, 15)!;
    expect(progressSentences(steady, 15, 15, true)[0]).toBe("About 50% of this trail’s 120 credits done: 60 finished, 60 to go.");
    expect(progressSentences(steady, 15, 15, true)[2]).toBe("On pace: this trail assumes 15 credits a term, which is your usual load.");
    expect(progressSentences(creditProgress(120, 120, 15, 15)!, 15, 15, false)).toEqual(["120 of 120 credits done. Confirm with your advisor that every requirement is met."]);
  });

  it("counts a load in classes at high school and credits everywhere else", () => {
    expect(loadUnitFor("high_school")).toBe("classes");
    expect(loadUnitFor("college")).toBe("credits");
    expect(loadUnitFor("workforce")).toBe("credits");
    expect([clampLoad(0), clampLoad(40), clampLoad(Number.NaN)]).toEqual([3, 24, 15]);
    expect([clampLoad(0, "classes"), clampLoad(40, "classes"), clampLoad(Number.NaN, "classes"), clampLoad(7, "classes")]).toEqual([1, 10, 6, 7]);
    expect([formatLoad(15, "credits"), formatLoad(1, "credits"), formatLoad(6, "classes"), formatLoad(1, "classes")]).toEqual(["15 credits", "1 credit", "6 classes", "1 class"]);
  });
});

describe("milestones", () => {
  const ids = milestones.map((item) => item.id);

  it("leads with the next three unticked milestones, in the trail's order", () => {
    expect(nextMilestones(milestones, []).map((item) => item.id)).toEqual(ids.slice(0, 3));
    expect(nextMilestones(milestones, [ids[0], ids[2]]).map((item) => item.id)).toEqual([ids[1], ids[3], ids[4]]);
    expect(nextMilestones(milestones, ids.slice(0, 5)).map((item) => item.id)).toEqual([ids[5]]);
    expect(nextMilestones(milestones, ids)).toEqual([]);
    expect(nextMilestones([], [])).toEqual([]);
  });

  it("ticks and unticks by id, and keeps ticks that belong to another trail", () => {
    expect(toggleMilestone([], ids[0])).toEqual([ids[0]]);
    expect(toggleMilestone([ids[0], ids[1]], ids[0])).toEqual([ids[1]]);
    const withOther = toggleMilestone(["another-trail-step"], ids[1]);
    expect(withOther).toEqual(["another-trail-step", ids[1]]);
    expect(milestonesDone(milestones, withOther)).toBe(1);
    expect(milestonesDone(greenTrail.milestones, ids)).toBe(3);
  });

  it("knows which of last time's three things are still open", () => {
    const todo = ids.slice(0, 3);
    expect(carriedOver(milestones, [], todo).map((item) => item.id)).toEqual(todo);
    expect(carriedOver(milestones, [ids[1]], todo).map((item) => item.id)).toEqual([ids[0], ids[2]]);
    expect(carriedOver(milestones, todo, todo)).toEqual([]);
    expect(carriedOver(milestones, [], undefined)).toEqual([]);
    expect(carriedOver(milestones, [], ["gone-from-this-trail"])).toEqual([]);
  });
});

describe("compare", () => {
  it("holds up to three careers", () => {
    expect(toggleShortlist([], "a")).toEqual(["a"]);
    expect(toggleShortlist(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleShortlist(["a", "b", "c"], "d")).toEqual(["a", "b", "c"]);
    expect(toggleShortlist(["a", "b", "c"], "c")).toEqual(["a", "b"]);
  });

  it("uses the blue trail as the standard one, else the least demanding", () => {
    expect(standardTrail([greenTrail, blueTrail])?.id).toBe("blue");
    expect(standardTrail([greenTrail])?.id).toBe("green");
    expect(standardTrail([])).toBeNull();
  });

  it("builds one row each for pay, entry schooling, years, tuition and outlook", () => {
    const rows = compareRows([{ card: nurseCard, trail: blueTrail }, { card: lawyerCard, trail: greenTrail }], "public_in_state");
    expect(rows.map((row) => row.id)).toEqual(["pay", "entry", "years", "tuition", "outlook"]);
    const cells = Object.fromEntries(rows.map((row) => [row.id, row.cells]));
    expect(cells.pay).toEqual([{ text: "$94K", note: "BLS 2024, national" }, { text: "$151K", note: "BLS 2024, national" }]);
    expect(cells.entry.map((cell) => cell.text)).toEqual(["Bachelor's degree", "Doctoral or professional degree"]);
    expect(cells.years).toEqual([{ text: "In about 4 years", note: null }, { text: "In about 2.5–3 years", note: "Full pay in about 4–5 years" }]);
    expect(cells.tuition).toEqual([{ text: "$47,800", note: null }, { text: "$21,000–$30,000", note: "Estimate" }]);
    expect(cells.outlook[1].text).toBe("Growing about as fast as average");
  });

  it("shows a placeholder while a career is still loading, and falls back when a price is missing", () => {
    const rows = compareRows([{ card: null, trail: null }, { card: physicianCard, trail: null }, { card: nurseCard, trail: greenTrail }], "private_nonprofit");
    const cells = Object.fromEntries(rows.map((row) => [row.id, row.cells.map((cell) => cell.text)]));
    expect(cells.pay).toEqual(["…", "at least $239K", "$94K"]);
    expect(cells.years).toEqual(["…", "…", "In about 2.5–3 years"]);
    // The green trail has no private price, so its in-state price is shown instead of nothing.
    expect(cells.tuition).toEqual(["…", "…", "$21,000–$30,000"]);
    expect(cells.outlook).toEqual(["…", "Not available", nurseCard.outlook!.label]);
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

describe("profile text, skills and survey scores", () => {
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
    const result = { version: "careerquest-survey-1.2" as const, answered_count: 2, not_sure_count: 0, has_direction: true, note: "", learning: [], location: [], work_style: [], careers: [
      { category: "Healthcare" as const, score: 0.8, answered_items: 3, reasons: [] }, { category: "Law" as const, score: null, answered_items: 0, reasons: [] },
    ] };
    expect(surveyScores(result)).toEqual({ Healthcare: 0.8 });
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
    const saved = toSavedCheckin(" Spring 2027 ", 15, "credits", courses, courseAdvice, [], new Date("2026-11-30T10:00:00.000Z"));
    expect(saved).toEqual({ term: "Spring 2027", saved_at: "2026-11-30T10:00:00.000Z", load_credits: 15,
      picks: [{ title: "BIOL 201 Human Anatomy", verdict: "priority" }, { title: "ENGL 102 College Writing II", verdict: "required" }],
      schedule: ["ENGL 102 College Writing II", "BIOL 201 Human Anatomy"],
      ask: [{ who: "Your academic advisor", question: "Which of these does the nursing program require?" }] });
  });

  it("keeps the unit, the three things set out and who to ask with a saved check-in", () => {
    const todo = ["class-prereqs", "experience-shadow", "money-fafsa", "one-too-many"];
    const saved = toSavedCheckin("Fall 2026", 6, "classes", courses, { ...courseAdvice, ask: [] }, todo, new Date("2026-09-01T10:00:00.000Z"));
    expect(saved).toMatchObject({ load_credits: 6, load_unit: "classes", todo: todo.slice(0, 3) });
    expect(saved.ask).toBeUndefined();
    expect(milestoneCheckin(" Spring  2027 ", todo, new Date("2026-11-30T10:00:00.000Z"))).toEqual({
      term: "Spring 2027", saved_at: "2026-11-30T10:00:00.000Z", load_credits: 15, picks: [], schedule: [], todo: todo.slice(0, 3) });
  });

  it("summarises the last check-in and suggests the next term", () => {
    const previous = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy", "ENGL 102 College Writing II"] };
    expect(sinceLastCheckin(previous, [])[0]).toContain("you planned 2 classes at a usual load of 15 credits");
    expect(sinceLastCheckin({ ...previous, load_credits: 6, load_unit: "classes" as const }, [])[0]).toContain("at a usual load of 6 classes");
    expect(sinceLastCheckin(previous, [])[1]).toContain("add them to your completed classes");
    expect(sinceLastCheckin(previous, ["biol 201 human anatomy"])[1]).toBe("1 of those is now in your completed list.");
    expect(suggestTerm(new Date(2026, 10, 30))).toBe("Spring 2027");
    expect(suggestTerm(new Date(2026, 3, 1))).toBe("Fall 2026");
    expect(suggestTerm(new Date(2027, 0, 15))).toBe("Spring 2027");
  });
});
