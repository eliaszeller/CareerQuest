import { describe, expect, it } from "vitest";
import { isAnchor, isRoute, readHash, resolveRoute, ROUTES, type Progress } from "./router";

const nothing: Progress = { character: false, draft: false, destination: false, trail: false, saved: false };

describe("reading the address bar", () => {
  it("maps a hash to a screen", () => {
    expect(readHash("")).toEqual({ path: "/", lost: false });
    expect(readHash("#/")).toEqual({ path: "/", lost: false });
    expect(readHash("#/trails")).toEqual({ path: "/trails", lost: false });
    expect(readHash("#/checkin/")).toEqual({ path: "/checkin", lost: false });
    expect(readHash("#/roadmap?from=email")).toEqual({ path: "/roadmap", lost: false });
    for (const route of ROUTES) expect(readHash(`#${route}`)).toEqual({ path: route, lost: false });
  });

  it("flags a route that does not exist instead of showing nothing", () => {
    expect(readHash("#/nope")).toEqual({ path: "/", lost: true });
    expect(readHash("#/trails/extra")).toEqual({ path: "/", lost: true });
    expect(readHash("#/constructor")).toEqual({ path: "/", lost: true });
  });

  it("treats in-page links as anchors, not screens", () => {
    expect(isAnchor("#how")).toBe(true);
    expect(isAnchor("#milestone-2")).toBe(true);
    expect(isAnchor("#/trails")).toBe(false);
    expect(isAnchor("#")).toBe(false);
    expect(isAnchor("")).toBe(false);
    expect(readHash("#how")).toEqual({ path: "/", lost: false });
    expect(isRoute("/sheet")).toBe(true);
    expect(isRoute("sheet")).toBe(false);
    expect(isRoute(null)).toBe(false);
  });
});

describe("prerequisites", () => {
  it("lets every screen open once its earlier steps are done", () => {
    const all: Progress = { character: true, draft: false, destination: true, trail: true, saved: true };
    for (const route of ROUTES) expect(resolveRoute(route, all)).toEqual({ path: route, reason: null });
  });

  it("always opens the screens that need nothing", () => {
    for (const route of ["/", "/start", "/build", "/resume", "/sources", "/survey"] as const) {
      expect(resolveRoute(route, nothing)).toEqual({ path: route, reason: null });
    }
  });

  it("sends a newcomer to the start, with a reason", () => {
    for (const route of ["/character", "/destination", "/trails", "/checkin", "/sheet", "/simulation", "/roadmap"] as const) {
      const resolved = resolveRoute(route, nothing);
      expect(resolved.path).toBe("/start");
      expect(resolved.reason).toContain("Build your character first");
    }
  });

  it("sends an unconfirmed draft back to the builder", () => {
    const resolved = resolveRoute("/character", { ...nothing, draft: true });
    expect(resolved.path).toBe("/build");
    expect(resolved.reason).toContain("Your draft is still here");
    expect(resolveRoute("/checkin", { ...nothing, draft: true }).path).toBe("/build");
  });

  it("goes back only as far as the first missing step", () => {
    const withCharacter = { ...nothing, character: true };
    expect(resolveRoute("/destination", withCharacter)).toEqual({ path: "/destination", reason: null });
    expect(resolveRoute("/trails", withCharacter).path).toBe("/destination");
    expect(resolveRoute("/checkin", withCharacter).path).toBe("/destination");
    const withCareer = { ...withCharacter, destination: true };
    expect(resolveRoute("/trails", withCareer)).toEqual({ path: "/trails", reason: null });
    for (const route of ["/checkin", "/sheet", "/simulation", "/roadmap"] as const) {
      expect(resolveRoute(route, withCareer).path).toBe("/trails");
      expect(resolveRoute(route, withCareer).reason).toContain("Choose a trail first");
    }
  });

  it("lets a returning student browse careers without rebuilding a character", () => {
    const returning = { ...nothing, saved: true };
    expect(resolveRoute("/destination", returning)).toEqual({ path: "/destination", reason: null });
    expect(resolveRoute("/trails", returning).path).toBe("/destination");
    expect(resolveRoute("/character", returning).path).toBe("/start");
  });
});
