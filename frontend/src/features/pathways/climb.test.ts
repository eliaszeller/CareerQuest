import { describe, expect, it } from "vitest";
import {
  buildClimb, buildScene, idleWindow, LEG_PITCH, markerName, routeYears, spotAt, summitText, tipAt, tipsFor, TIPS, wholeWindow, type ClimbMarker, type ClimbScene, type Tip,
} from "./climb";
import type { Milestone, Trail } from "./contract";
import type { SavedCheckin } from "./storage";
import { blueTrail, greenTrail, milestones } from "./testData";

const checkin = (term: string): SavedCheckin => ({ term, saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"] });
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
    expect(climb).toMatchObject({ climber: 0, nextKind: "class", summit: false, stepsDone: 0, stepsTotal: 6, creditPercent: null });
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

  it("draws every camp and every step however long the trail, with the last two check-ins", () => {
    const many: Milestone[] = Array.from({ length: 20 }, (_, index) => ({ id: `m${index}`, label: `Step ${index + 1}`, timing: "", kind: "class", detail: null }));
    const long: Trail = { ...blueTrail, milestones: many };
    const done = many.slice(0, 5).map((item) => item.id);
    const climb = buildClimb(long, done, [checkin("Fall 2025"), checkin("Spring 2026"), checkin("Fall 2026")], null);
    expect(climb.markers.filter((marker) => marker.type === "milestone").map((marker) => marker.milestoneId)).toEqual(many.map((item) => item.id));
    expect(climb.markers.filter((marker) => marker.type === "camp")).toHaveLength(blueTrail.stages.length);
    expect(climb.markers.filter((marker) => marker.type === "checkin").map((marker) => marker.short)).toEqual(["Spring 2026", "Fall 2026"]);
    expect(climb).toMatchObject({ stepsDone: 5, stepsTotal: 20 });
    expect(climb.markers[climb.climber]).toMatchObject({ milestoneId: "m5", state: "next" });
    // The same camps and steps in the same order, whatever has been ticked: the mountain never reshuffles.
    const order = (ticked: string[]): string[] => buildClimb(long, ticked, [], null).markers.filter((marker) => marker.type === "camp" || marker.type === "milestone").map((marker) => marker.id);
    expect(order(done)).toEqual(order([]));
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

describe("the climb's scene", () => {
  const fall = checkin("Fall 2026");
  const climbAt = (done: string[], checkins: SavedCheckin[] = [fall, checkin("Spring 2027")]) => buildClimb(blueTrail, done, checkins, 32);
  /** The same trail at every stage of the climb: nothing done, then one more step each time. */
  const stages = [climbAt([]), ...everyStep.map((_, index) => climbAt(everyStep.slice(0, index + 1))), buildClimb(blueTrail, everyStep, [fall], 120)];
  const sceneOf = (climb: { markers: ClimbMarker[]; climber: number }): ClimbScene => buildScene(climb.markers, routeYears(blueTrail), climb.climber);
  const onTrail = (marker: ClimbMarker): boolean => marker.type === "camp" || marker.type === "milestone";
  const onLevel = (scene: ClimbScene, y: number): boolean => [...scene.treads, ...scene.ledges].some((tread) => !tread.stair && tread.y === y);

  it("draws more switchbacks, on a taller mountain, for a longer route", () => {
    const markers = climbAt([]).markers;
    expect(routeYears(blueTrail)).toBe(4);
    expect(routeYears(greenTrail)).toBe(5);
    expect(buildScene([], 0).legs).toBe(3);
    const long = buildScene([], 12);
    expect(long.legs).toBeGreaterThan(3);
    expect(long.height - buildScene([], 0).height).toBe((long.legs - 3) * LEG_PITCH);
    // The camps and steps decide the rest: four camps need five legs at least.
    expect(buildScene(markers, 2).legs).toBeGreaterThanOrEqual(5);
    expect(buildScene(markers, 2)).toEqual(buildScene(markers, 2));
  });

  it("keeps its shape while steps are ticked: only the check-in flags move", () => {
    const first = sceneOf(stages[0]);
    for (const climb of stages) {
      const scene = sceneOf(climb);
      expect([scene.width, scene.height, scene.legs, scene.length]).toEqual([first.width, first.height, first.legs, first.length]);
      expect(scene.treads).toEqual(first.treads);
      expect(scene.rows).toEqual(first.rows);
      const fixed = (which: typeof climb, drawn: ClimbScene): string[] => which.markers.map((marker, index) => (onTrail(marker) ? `${marker.id}@${drawn.places[index].x},${drawn.places[index].y}` : "")).filter(Boolean);
      expect(fixed(climb, scene)).toEqual(fixed(stages[0], first));
    }
  });

  it("never crowds a leg: at most two step flags on each, well apart, with camps on their own ledges at the turns", () => {
    for (const climb of stages) {
      const { markers } = climb;
      const scene = sceneOf(climb);
      expect(scene.places).toHaveLength(markers.length);
      expect(scene.flagsPerLeg).toHaveLength(scene.legs);
      for (const count of scene.flagsPerLeg) expect(count).toBeLessThanOrEqual(2);
      expect(scene.flagsPerLeg.reduce((sum, count) => sum + count, 0)).toBe(markers.filter((marker) => marker.type === "milestone").length);
      const flags = markers.map((marker, index) => (marker.type === "camp" ? null : scene.places[index])).filter((place) => place !== null);
      for (const one of flags) for (const other of flags) {
        if (one !== other && Math.abs(one.y - other.y) < LEG_PITCH - 8) expect(Math.abs(one.x - other.x)).toBeGreaterThanOrEqual(13);
      }
      markers.forEach((marker, index) => {
        const place = scene.places[index];
        // Everything stands on the trail or on a ledge, inside the mountain.
        expect(onLevel(scene, place.y)).toBe(true);
        const row = scene.rows.find((item) => item.y >= place.y - 2);
        expect(row !== undefined && row.left < place.x && place.x < row.right).toBe(true);
        if (marker.type === "camp") expect(scene.ledges.some((ledge) => ledge.y === place.y && ledge.x <= place.x && place.x <= ledge.x + ledge.w && ledge.w >= 30)).toBe(true);
      });
    }
  });

  it("plants past check-ins behind the climber and the next one, with its sign, on a ledge ahead", () => {
    const start = sceneOf(stages[0]);
    const startMarkers = stages[0].markers;
    const here = spotAt(start, start.stands[stages[0].climber]);
    startMarkers.forEach((marker, index) => {
      // On the first leg there is no leg below: they stand at the trailhead, behind the climber.
      if (marker.type === "checkin") { expect(start.places[index].y).toBeGreaterThanOrEqual(here.y); expect(start.places[index].x).toBeLessThan(here.x - 12); }
    });
    for (const climb of stages) {
      const scene = sceneOf(climb);
      const stand = spotAt(scene, scene.stands[climb.climber]);
      const at = climb.markers.findIndex((marker) => marker.type === "checkpoint");
      if (at === -1) { expect(scene.sign).toBeNull(); continue; }
      const flag = scene.places[at];
      // Ahead means higher up, or at least no lower than where the climber stands.
      expect(flag.y).toBeLessThanOrEqual(stand.y);
      if (scene.sign) {
        expect(scene.sign.y === flag.y && Math.abs(scene.sign.x - flag.x) >= 20).toBe(true);
        expect(scene.ledges.some((ledge) => ledge.y === flag.y && ledge.w >= 40 && ledge.x <= flag.x && flag.x <= ledge.x + ledge.w)).toBe(true);
        expect(flag.y).toBeLessThan(stand.y);
      }
      climb.markers.forEach((marker, index) => { if (marker.type === "checkin") expect(scene.places[index].y).toBeGreaterThanOrEqual(stand.y); });
    }
  });

  it("lays the trail as switchbacks that only ever climb, from the ground to the summit flag", () => {
    const scene = sceneOf(stages[0]);
    let turns = 0;
    scene.pieces.forEach((piece, index) => {
      if (index === 0) return;
      const before = scene.pieces[index - 1];
      expect(piece.s).toBe(before.s + before.len);
      expect(piece.y).toBeLessThanOrEqual(before.y);
      expect(piece.x).toBe(before.x + before.dir * before.len);
      if (piece.dir !== before.dir) turns += 1;
    });
    expect(turns).toBe(scene.legs - 1);
    expect(scene.pieces[0].y).toBe(scene.ground - 2);
    expect(scene.summit.y).toBe(scene.pieces[scene.pieces.length - 1].y);
    expect(spotAt(scene, -5)).toEqual(spotAt(scene, 0));
    expect(spotAt(scene, scene.length + 50)).toEqual(spotAt(scene, scene.length - 1));
    expect(scene.summit.y).toBeGreaterThanOrEqual(60);
    expect(scene.width).toBeGreaterThanOrEqual(288);
  });

  it("stands the climber just short of the next camp or step, further along with each one, and on the summit at the end", () => {
    for (const climb of stages) {
      const { markers } = climb;
      const scene = sceneOf(climb);
      expect(scene.stands).toHaveLength(markers.length + 1);
      expect(scene.ahead).toHaveLength(markers.length + 1);
      for (let index = 1; index < scene.stands.length; index++) expect(scene.stands[index]).toBeGreaterThanOrEqual(scene.stands[index - 1]);
      markers.forEach((marker, index) => {
        if (!onTrail(marker)) return;
        const stand = spotAt(scene, scene.stands[index]);
        const place = scene.places[index];
        expect(scene.ahead[index]).toEqual(place);
        // Below a camp the climber waits at the foot of its stair; by a flag, on the same stretch, clear of pole and cloth.
        if (marker.type === "camp") expect(stand.y - place.y).toBeGreaterThanOrEqual(20);
        else { expect(Math.abs(stand.y - place.y)).toBeLessThanOrEqual(2); expect(Math.abs(stand.x - place.x)).toBeGreaterThanOrEqual(12); expect(Math.abs(stand.x - place.x)).toBeLessThanOrEqual(22); }
      });
      const top = spotAt(scene, scene.stands[markers.length]);
      expect(top.y).toBe(scene.summit.y);
      expect(Math.abs(top.x - scene.summit.x)).toBeLessThanOrEqual(16);
    }
  });

  it("keeps Sherpa John near the climber, on level trail, and off the climber and every marker", () => {
    for (const climb of stages) {
      const { markers } = climb;
      const scene = sceneOf(climb);
      scene.stands.forEach((stand, index) => {
        const climber = spotAt(scene, stand);
        const john = spotAt(scene, scene.sherpa[index]);
        expect(Math.abs(scene.sherpa[index] - stand)).toBeLessThanOrEqual(120);
        expect(scene.pieces.some((piece) => piece.flat && piece.s <= scene.sherpa[index] && scene.sherpa[index] < piece.s + piece.len)).toBe(true);
        expect(Math.abs(john.x - climber.x) >= 18 || Math.abs(john.y - climber.y) >= 28).toBe(true);
        markers.forEach((marker, place) => {
          const at = scene.places[place];
          if (Math.abs(at.y - john.y) > 26) return;
          expect(Math.abs(at.x + (marker.type === "camp" ? 0 : 4) - john.x)).toBeGreaterThanOrEqual(marker.type === "camp" ? 24 : 9);
        });
      });
    }
  });

  it("opens on the student's own switchback: a window of one size holding the climber, Sherpa John and what is next", () => {
    for (const size of [{ width: 192, height: 108 }, { width: 152, height: 116 }]) for (const climb of stages) {
      const scene = sceneOf(climb);
      for (let climber = 0; climber <= climb.markers.length; climber++) {
        const view = idleWindow(scene, climber, size);
        expect(view.width).toBe(size.width);
        expect(view.height).toBe(size.height);
        expect(view.x).toBeGreaterThanOrEqual(0);
        expect(view.y).toBeGreaterThanOrEqual(0);
        expect(view.x + view.width).toBeLessThanOrEqual(scene.width);
        expect(view.y + view.height).toBeLessThanOrEqual(scene.height);
        for (const spot of [spotAt(scene, scene.stands[climber]), spotAt(scene, scene.sherpa[climber]), scene.ahead[climber]]) {
          expect(spot.x).toBeGreaterThanOrEqual(view.x + 8);
          expect(spot.x).toBeLessThanOrEqual(view.x + view.width - 8);
          expect(spot.y).toBeGreaterThan(view.y + 20);
          expect(spot.y).toBeLessThanOrEqual(view.y + view.height);
        }
      }
      expect(wholeWindow(scene)).toEqual({ x: 0, y: 0, width: scene.width, height: scene.height });
    }
  });

  it("copes with nothing to draw", () => {
    const scene = buildScene([]);
    expect(scene.places).toEqual([]);
    expect(scene.stands).toHaveLength(1);
    expect(spotAt(scene, scene.stands[0]).y).toBe(scene.summit.y);
    expect(idleWindow(scene, 0, { width: 192, height: 108 }).height).toBe(108);
  });
});

describe("the summit banner", () => {
  it("says how far the summit is in words", () => {
    expect(summitText(blueTrail)).toBe("About 4 years to the summit");
    expect(summitText(greenTrail)).toBe("About 2.5–3 years to the summit");
    expect(summitText({ ...blueTrail, years_to_start: { low: 0, high: 0.5 } })).toBe("Up to 6 months to the summit");
    expect(summitText({ ...blueTrail, years_to_start: { low: 0, high: 0 } })).toBe("The summit is within reach now");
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

  it("cycles through the tips, and no tip comes with a button", () => {
    const tips = tipsFor("experience", "workforce");
    expect(tipAt(tips, 0)).toBe(tips[0]);
    expect(tipAt(tips, tips.length)).toBe(tips[0]);
    expect(tipAt(tips, tips.length + 1)).toBe(tips[1]);
    expect(tipAt([], 0)).toBeNull();
    for (const tip of TIPS) expect(Object.keys(tip).filter((key) => !["id", "kind", "text", "stages"].includes(key))).toEqual([]);
  });
});
