import { describe, expect, it } from "vitest";
import {
  buildClimb, climbShape, compareTrail, focusWindow, forkPath, layoutClimb, markerName, MAX_MARKERS, routeYears, summitText, tipAt, tipsFor, TIPS, trailPoint, wholeWindow, type Tip,
} from "./climb";
import type { Milestone, Trail } from "./contract";
import type { SavedCheckin } from "./storage";
import { blueTrail, greenTrail, milestones } from "./testData";

const checkin = (term: string): SavedCheckin => ({ term, saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"] });
const ids = (trail: Trail, done: string[], checkins: SavedCheckin[] = [], credits: number | null = null) => buildClimb(trail, done, checkins, credits).markers.map((marker) => marker.id);
const everyStep = milestones.map((item) => item.id);

describe("the climb's markers", () => {
  it("puts camps and flags in climbing order, with the next check-in three open steps ahead", () => {
    const climb = buildClimb(blueTrail, [], [], null);
    expect(climb.markers.map((marker) => marker.id)).toEqual([
      "step-class-prereqs", "step-experience-shadow", "step-money-fafsa", "checkpoint", "step-application-program",
      "camp-0", "step-exam-nclex", "camp-1", "camp-2", "step-backup-name", "camp-3",
    ]);
    expect(climb.markers[0].state).toBe("next");
    expect(climb.markers.slice(1).every((marker) => marker.state === "later")).toBe(true);
    expect(climb).toMatchObject({ climber: 0, nextKind: "class", summit: false, stepsDone: 0, stepsTotal: 6, laterSteps: 0, earlierSteps: 0, creditPercent: null });
    expect(climb.markers.find((marker) => marker.id === "camp-0")).toMatchObject({ type: "camp", short: "School", label: "Bachelor of Science in Nursing", timing: "About 4 years", kind: "class" });
  });

  it("fills ticked flags, stands the climber after them and puts past check-ins just behind", () => {
    const climb = buildClimb(blueTrail, ["class-prereqs"], [checkin("Fall 2026")], 32);
    expect(climb.markers.slice(0, 4).map((marker) => [marker.id, marker.state])).toEqual([
      ["step-class-prereqs", "done"], ["checkin-0", "done"], ["step-experience-shadow", "next"], ["step-money-fafsa", "later"],
    ]);
    expect(climb).toMatchObject({ climber: 2, nextKind: "experience", stepsDone: 1, creditPercent: 26 });
    expect(climb.markers[1]).toMatchObject({ type: "checkin", short: "Fall 2026", label: "Fall 2026 check-in", timing: "1 class planned" });
    expect(markerName(climb.markers[2])).toBe("Step, Try it first: Shadow or volunteer where nurses work, next");
    expect(markerName(climb.markers[1])).toBe("Past check-in: Fall 2026 check-in, done");
  });

  it("reaches a camp only when every flag below it is ticked, and a school camp only with the credits", () => {
    const below = ["class-prereqs", "experience-shadow", "money-fafsa", "application-program"];
    const state = (done: string[], credits: number | null) => buildClimb(blueTrail, done, [], credits).markers.find((marker) => marker.id === "camp-0")?.state;
    expect(state(below.slice(0, 3), null)).toBe("later");
    expect(state(below, null)).toBe("done");
    expect(state(below, 60)).toBe("next");
    expect(state(below, 120)).toBe("done");
  });

  it("is at the summit once everything is done, with no next check-in left to plant", () => {
    const climb = buildClimb(blueTrail, everyStep, [checkin("Fall 2026")], 120);
    expect(climb.summit).toBe(true);
    expect(climb.climber).toBe(climb.markers.length);
    expect(climb.nextKind).toBe("work");
    expect(climb.markers.every((marker) => marker.state === "done")).toBe(true);
    expect(climb.markers.some((marker) => marker.type === "checkpoint")).toBe(false);
    // Every step ticked but the credits not finished: the climber waits at the school camp.
    expect(buildClimb(blueTrail, everyStep, [], 60)).toMatchObject({ summit: false, nextKind: "class" });
  });

  it("never draws more than twelve markers: it keeps the next steps and counts the rest", () => {
    const many: Milestone[] = Array.from({ length: 20 }, (_, index) => ({ id: `m${index}`, label: `Step ${index + 1}`, timing: "", kind: "class", detail: null }));
    const long: Trail = { ...blueTrail, milestones: many };
    const done = many.slice(0, 5).map((item) => item.id);
    const climb = buildClimb(long, done, [checkin("Fall 2025"), checkin("Spring 2026"), checkin("Fall 2026")], null);
    expect(climb.markers).toHaveLength(MAX_MARKERS);
    expect(climb.markers.filter((marker) => marker.type === "milestone").map((marker) => marker.milestoneId)).toEqual(["m4", "m5", "m6", "m7", "m8"]);
    expect(climb.markers.filter((marker) => marker.type === "checkin").map((marker) => marker.short)).toEqual(["Spring 2026", "Fall 2026"]);
    expect(climb).toMatchObject({ earlierSteps: 4, laterSteps: 11, stepsDone: 5, stepsTotal: 20 });
    expect(climb.markers[climb.climber]).toMatchObject({ milestoneId: "m5", state: "next" });
    expect(ids(long, [])).toHaveLength(MAX_MARKERS);
  });

  it("copes with a trail that has no milestones or no stages", () => {
    const bare = buildClimb({ ...blueTrail, milestones: [] }, [], [], null);
    expect(bare.markers.map((marker) => marker.type)).toEqual(["checkpoint", "camp", "camp", "camp", "camp"]);
    expect(markerName(bare.markers[0])).toBe("Next checkpoint: New term? Add this term’s classes");
    expect(bare).toMatchObject({ climber: 0, nextKind: "class", stepsTotal: 0 });
    expect(buildClimb({ ...blueTrail, milestones: [], stages: [] }, [], [], null)).toMatchObject({ markers: [], climber: 0, summit: false });
  });
});

describe("steps that don’t apply", () => {
  it("counts a skipped step as passed, moves on to the next one, and keeps it apart from done", () => {
    const climb = buildClimb(blueTrail, [], [], null, ["class-prereqs"]);
    expect(climb.markers.slice(0, 2).map((marker) => [marker.id, marker.state])).toEqual([["step-class-prereqs", "skipped"], ["step-experience-shadow", "next"]]);
    expect(climb).toMatchObject({ climber: 1, stepsDone: 0, stepsSkipped: 1, nextKind: "experience" });
    expect(markerName(climb.markers[0])).toBe("Step, Classes: Finish anatomy and physiology, doesn’t apply to me");
  });

  it("lets a done step win over a skipped one, and reaches camps and the summit past skipped steps", () => {
    expect(buildClimb(blueTrail, ["class-prereqs"], [], null, ["class-prereqs"])).toMatchObject({ stepsDone: 1, stepsSkipped: 0 });
    const climb = buildClimb(blueTrail, everyStep.slice(0, 3), [], 120, everyStep.slice(3));
    expect(climb).toMatchObject({ summit: true, stepsDone: 3, stepsSkipped: 3 });
    expect(climb.markers.filter((marker) => marker.type === "camp").every((marker) => marker.state === "done")).toBe(true);
  });
});

describe("the climb's layout", () => {
  const analyst = climbShape(4);
  const physician = climbShape(11);

  it("draws a taller mountain, with more switchbacks, for a longer route", () => {
    expect(physician.height).toBeGreaterThan(analyst.height + 100);
    expect(physician.trail.length).toBeGreaterThan(analyst.trail.length);
    expect(climbShape(0).height).toBe(430);
    expect(climbShape(40).height).toBe(660);
    expect(routeYears(blueTrail)).toBe(4);
    expect(routeYears(greenTrail)).toBe(5);
    for (const shape of [analyst, physician, climbShape(0)]) {
      // The trail only ever climbs, from base camp to just under the summit flag.
      for (let index = 1; index < shape.trail.length; index++) expect(shape.trail[index][1]).toBeLessThan(shape.trail[index - 1][1]);
      expect(shape.trail[0]).toEqual([150, shape.base - 12]);
      expect(shape.trail[shape.trail.length - 1]).toEqual([200, 70]);
    }
  });

  it("keeps every marker on the trail, evenly spaced by height so labels never share a line", () => {
    for (const shape of [analyst, physician]) {
      const { points } = layoutClimb(shape, MAX_MARKERS, 3);
      expect(points).toHaveLength(MAX_MARKERS);
      for (let index = 1; index < points.length; index++) expect(points[index - 1].y - points[index].y).toBeGreaterThanOrEqual(24);
      for (const point of points) {
        expect(point.x).toBeGreaterThanOrEqual(130);
        expect(point.x).toBeLessThanOrEqual(270);
        expect(Math.abs(trailPoint(shape, point.y).x - point.x)).toBeLessThanOrEqual(2);
      }
    }
  });

  it("stands the climber just below the marker being walked toward, and at the top when done", () => {
    const { points, climber } = layoutClimb(analyst, 6, 2);
    expect(climber.y).toBeLessThan(points[1].y);
    expect(climber.y).toBeGreaterThan(points[2].y);
    expect(layoutClimb(analyst, 6, 6).climber.y).toBeLessThan(layoutClimb(analyst, 6, 6).points[5].y);
    expect(layoutClimb(analyst, 0, 0).points).toEqual([]);
  });

  it("keeps Sherpa John off every marker, and labels off Sherpa John, wherever the climber is", () => {
    for (const shape of [analyst, physician, climbShape(0)]) for (const count of [4, 8, MAX_MARKERS]) for (let at = 0; at <= count; at++) {
      const { points, sherpa } = layoutClimb(shape, count, at);
      for (const point of points) {
        const apart = point.x + 17 <= sherpa.x - 20 || point.x - 17 >= sherpa.x + 20 || point.y + 17 <= sherpa.y - 54 || point.y - 17 >= sherpa.y + 6;
        expect(apart).toBe(true);
        const from = point.label === "left" ? point.x - 120 : point.x + 16;
        const overJohn = from < sherpa.x + 20 && from + 104 > sherpa.x - 20 && point.y - 10 < sherpa.y + 6 && point.y + 10 > sherpa.y - 54;
        if (point.label === point.heading) expect(overJohn).toBe(false);
      }
    }
  });

  it("opens on where the student is: the last marker passed, the climber and the next few", () => {
    const layout = layoutClimb(physician, MAX_MARKERS, 5);
    const view = focusWindow(physician, layout, 5);
    const seen = layout.points.map((point, index) => (point.y > view.y && point.y < view.y + view.height ? index : -1)).filter((index) => index >= 0);
    for (const index of [4, 5, 6, 7, 8]) expect(seen).toContain(index);
    expect(seen.length).toBeLessThanOrEqual(8);
    expect(view.height).toBeLessThan(physician.height);
    expect(Math.abs(view.width / view.height - 10 / 9)).toBeLessThan(0.02);
    expect(view.x).toBeGreaterThanOrEqual(0);
    expect(view.x + view.width).toBeLessThanOrEqual(400);
    expect(layout.climber.y).toBeGreaterThan(view.y);
    expect(layout.climber.y).toBeLessThan(view.y + view.height);
    // At the start it reaches down to base camp; at the end, up to the summit flag.
    const start = focusWindow(physician, layoutClimb(physician, MAX_MARKERS, 0), 0);
    expect(start.y + start.height).toBeGreaterThan(physician.base);
    expect(focusWindow(physician, layoutClimb(physician, MAX_MARKERS, MAX_MARKERS), MAX_MARKERS).y).toBe(0);
    expect(wholeWindow(physician)).toEqual({ x: 0, y: 0, width: 400, height: physician.height });
  });
});

describe("the summit label and the forks", () => {
  it("says how far the summit is in words", () => {
    expect(summitText(blueTrail)).toBe("About 4 years to the summit");
    expect(summitText(greenTrail)).toBe("About 2.5–3 years to the summit");
    expect(summitText({ ...blueTrail, years_to_start: { low: 0, high: 0.5 } })).toBe("Up to 6 months to the summit");
    expect(summitText({ ...blueTrail, years_to_start: { low: 0, high: 0 } })).toBe("The summit is within reach now");
  });

  it("draws a fork from base camp to the summit, one on each side of the mountain", () => {
    const shape = climbShape(4);
    const [left, right] = [forkPath(shape, 0), forkPath(shape, 1)];
    for (const path of [left, right]) {
      expect(path.startsWith(`M150 ${shape.base - 12}L`)).toBe(true);
      expect(path.endsWith("L200 70")).toBe(true);
    }
    expect(Number(left.split("L")[1].split(" ")[0])).toBeLessThan(120);
    expect(Number(right.split("L")[1].split(" ")[0])).toBeGreaterThan(280);
  });

  it("compares another trail with the student's own in one line", () => {
    expect(compareTrail(blueTrail, greenTrail, "public_in_state")).toBe("About 1.5 years sooner, with about $22,300 less in tuition, compared with your trail.");
    expect(compareTrail(greenTrail, blueTrail, "public_in_state")).toBe("About 1.5 years longer, with about $22,300 more in tuition, compared with your trail.");
    expect(compareTrail(blueTrail, greenTrail, "private_nonprofit")).toBe("About 1.5 years sooner than your trail. No tuition figure to compare.");
    expect(compareTrail(blueTrail, blueTrail, "public_in_state")).toBe("About the same time and tuition as your trail.");
  });
});

describe("Sherpa John's tips", () => {
  const kinds = ["class", "exam", "application", "licence", "experience", "money", "backup", "work", "checkin"] as const;

  it("has several tips for every kind of step and every life stage", () => {
    for (const kind of kinds) for (const stage of ["high_school", "college", "graduate_or_professional", "workforce", null] as const) {
      expect(tipsFor(kind, stage).length).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps every tip short, with no figures to go stale", () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(40);
    for (const tip of TIPS) {
      expect(tip.text.split(/\s+/).length).toBeLessThanOrEqual(27);
      expect(/\d|\$|%/.test(tip.text)).toBe(false);
      expect(/guarantee/i.test(tip.text)).toBe(false);
    }
    expect(new Set(TIPS.map((tip) => tip.id)).size).toBe(TIPS.length);
  });

  it("gives the tips written for this life stage first and leaves out other stages'", () => {
    const tips: Tip[] = [
      { id: "a", kind: "class", text: "For everyone." },
      { id: "b", kind: "class", text: "For college.", stages: ["college"] },
      { id: "c", kind: "class", text: "For high school.", stages: ["high_school"] },
      { id: "d", kind: "exam", text: "Another kind." },
    ];
    expect(tipsFor("class", "college", tips).map((tip) => tip.id)).toEqual(["b", "a"]);
    expect(tipsFor("class", null, tips).map((tip) => tip.id)).toEqual(["a"]);
    expect(tipsFor("money", "college", tips)).toEqual([]);
  });

  it("cycles through the tips and has a résumé tip with its button for experience steps", () => {
    const tips = tipsFor("experience", "workforce");
    expect(tipAt(tips, 0)).toBe(tips[0]);
    expect(tipAt(tips, tips.length)).toBe(tips[0]);
    expect(tipAt(tips, tips.length + 1)).toBe(tips[1]);
    expect(tipAt([], 0)).toBeNull();
    expect(tips[0]).toMatchObject({ action: "resume" });
    expect(tips[0].text).toMatch(/résumé/);
    expect(tipsFor("work", "college").some((tip) => tip.action === "resume")).toBe(true);
  });
});
