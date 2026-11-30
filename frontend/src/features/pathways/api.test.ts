import { afterEach, describe, expect, it, vi } from "vitest";
import { adviseCourses, askPlan, asProblem, CHAT_TIMEOUT_MS, loadAdvisor, loadDestinations, loadTrails, PathwaysError, readCourseText, REQUEST_TIMEOUT_MS } from "./api";
import type { ChatRequest, CourseAdviceRequest } from "./contract";
import { chatFromPlan, courseAdvice, courseList, destinationsResponse, fakeFetch, trailsResponse } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const trailsRequest = { soc: "29-1141.00", life_stage: "college" as const };
const adviseRequest: CourseAdviceRequest = { soc: "29-1141.00", term: "Fall 2027", courses: [], load: 15, load_unit: "credits" };
const chatRequest: ChatRequest = { soc: "29-1141.00", life_stage: "college", study: "public_in_state", living: "campus", history: [], intent: "worth_it" };
/** How a call failed: its PathwaysError kind, or "resolved" if it did not fail. */
async function kindOf(call: Promise<unknown>): Promise<string> {
  try { await call; return "resolved"; }
  catch (reason) { return reason instanceof PathwaysError ? reason.kind : `threw ${String(reason)}`; }
}
/** A fetch that never answers: it only ends when its signal aborts, as a hung server would. */
function hangingFetch() {
  return vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    const stop = () => reject(new DOMException("Aborted", "AbortError"));
    if (init?.signal?.aborted) stop();
    init?.signal?.addEventListener("abort", stop);
  }));
}

describe("pathways requests", () => {
  it("returns a checked reply", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse, "/pathways/destinations": destinationsResponse })));
    expect(await loadTrails(trailsRequest)).toEqual(trailsResponse);
    expect(await loadDestinations({ limit: 12 })).toEqual(destinationsResponse);
  });

  it("tells the three failures apart", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("network");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": { detail: "careers.db is missing" } }, 503)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("not_built");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": { detail: "No O*NET occupation has that code." } }, 404)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("not_found");
    expect(await kindOf(loadAdvisor({ ...trailsRequest, study: "public_in_state", preference: "balanced" }))).toBe("not_found");
    expect(await kindOf(adviseCourses(adviseRequest))).toBe("not_found");
    expect(await kindOf(askPlan(chatRequest))).toBe("not_found");
  });

  it("sends the student's stage with a list to read, and the load in its unit with a request for advice", async () => {
    const fetchMock = vi.fn(fakeFetch({ "/pathways/courses/read-text": courseList, "/pathways/courses/advise": courseAdvice }));
    vi.stubGlobal("fetch", fetchMock);
    await readCourseText("Algebra 2", undefined, "high_school");
    await readCourseText("BIOL 201");
    await adviseCourses({ ...adviseRequest, load: 6, load_unit: "classes", life_stage: "high_school" });
    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)));
    expect(bodies[0]).toEqual({ text: "Algebra 2", life_stage: "high_school" });
    expect(bodies[1]).toEqual({ text: "BIOL 201" });
    expect(bodies[2]).toMatchObject({ load: 6, load_unit: "classes", life_stage: "high_school" });
    expect("load_credits" in bodies[2]).toBe(false);
  });

  it("asks the plan chat and checks its reply", async () => {
    const fetchMock = vi.fn(fakeFetch({ "/pathways/chat": chatFromPlan }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await askPlan(chatRequest)).toEqual(chatFromPlan);
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toBe("/api/v1/pathways/chat");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/chat": { ...chatFromPlan, generated_by: "template" } })));
    expect(await kindOf(askPlan(chatRequest))).toBe("server");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/chat": {} })));
    expect(await kindOf(askPlan(chatRequest))).toBe("server");
    warn.mockRestore();
  });

  it("treats a 404 on a route that looks up no career as a server problem", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, 404)));
    expect(await kindOf(loadDestinations({}))).toBe("server");
    expect(await kindOf(readCourseText("BIOL 201 Human Anatomy"))).toBe("server");
  });

  it("treats gateway errors as an unreachable server and other errors as a server problem", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": {} }, 502)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("network");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": {} }, 504)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("network");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": { detail: "Internal Server Error" } }, 500)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("server");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": { detail: "Check the fields." } }, 422)));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("server");
  });

  it("turns a 200 reply of the wrong shape into a server problem, not a crash", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const body of [{}, null, [], { ...trailsResponse, trails: null }, "<html></html>"]) {
      vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": body })));
      expect(await kindOf(loadTrails(trailsRequest))).toBe("server");
      expect(await kindOf(loadDestinations({}))).toBe("server");
      expect(await kindOf(loadAdvisor({ ...trailsRequest, study: "public_in_state", preference: "balanced" }))).toBe("server");
      expect(await kindOf(readCourseText("x"))).toBe("server");
      expect(await kindOf(adviseCourses(adviseRequest))).toBe("server");
    }
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } })));
    expect(await kindOf(loadTrails(trailsRequest))).toBe("server");
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/": courseAdvice })));
    expect(await kindOf(adviseCourses(adviseRequest))).toBe("resolved");
  });

  it("gives up after 20 seconds", async () => {
    vi.useFakeTimers();
    const fetchMock = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const outcome = kindOf(loadTrails(trailsRequest));
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(REQUEST_TIMEOUT_MS).toBe(20_000);
    expect(await outcome).toBe("timeout");
  });

  it("gives the plan chat 45 seconds, because it can make two model calls", async () => {
    vi.useFakeTimers();
    const fetchMock = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    let failure: unknown = null;
    const outcome = askPlan(chatRequest).catch((reason: unknown) => { failure = reason; });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 5_000);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(CHAT_TIMEOUT_MS - REQUEST_TIMEOUT_MS - 5_000);
    await outcome;
    expect(CHAT_TIMEOUT_MS).toBe(45_000);
    expect(failure instanceof PathwaysError && failure.kind).toBe("timeout");
    expect(failure instanceof PathwaysError && failure.waited).toBe(45);
    expect(new PathwaysError("timeout").waited).toBe(20);
  });

  it("reports a cancelled request as cancelled, before or during the call", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const controller = new AbortController();
    const outcome = kindOf(loadTrails(trailsRequest, controller.signal));
    controller.abort();
    expect(await outcome).toBe("cancelled");
    expect(await kindOf(loadTrails(trailsRequest, controller.signal))).toBe("cancelled");
  });

  it("wraps anything else that was thrown", () => {
    const known = new PathwaysError("not_found");
    expect(asProblem(known)).toBe(known);
    expect(asProblem(new Error("boom")).kind).toBe("server");
    expect(asProblem("boom").kind).toBe("server");
  });
});
