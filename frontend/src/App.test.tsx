import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { LEGACY_PLAN_KEY, planFor, PLANS_KEY, readStore, type SavedPlan } from "./features/pathways/storage";
import { courseAdvice, courseList, destinationsResponse, trailsResponse } from "./features/pathways/testData";
import { SESSION_KEY } from "./session";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

const NURSE = "29-1141.00";
const ELECTRICIAN = "47-2111.00";
/** Put saved plans in this browser the way the app stores them. The first one is the active plan. */
function seed(...plans: SavedPlan[]) {
  window.localStorage.setItem(PLANS_KEY, JSON.stringify({ version: 2, active: plans[0].soc, plans: Object.fromEntries(plans.map((item) => [item.soc, item])) }));
}
const savedPlans = () => readStore().store;
/** What a browser reload does to the app: everything in memory goes, storage and the address stay. */
function reload() {
  cleanup();
  render(<App />);
}

/** Approval echoes the profile back; the pathways routes answer with sample data. */
function stubApi() {
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/characters/approve")) return { ok: true, status: 200, json: async () => ({ ...JSON.parse(String(options?.body)), approval_status: "approved" }) };
    if (path.endsWith("/pathways/destinations")) return { ok: true, status: 200, json: async () => destinationsResponse };
    if (path.endsWith("/pathways/trails")) return { ok: true, status: 200, json: async () => trailsResponse };
    if (path.endsWith("/pathways/courses/read-text")) return { ok: true, status: 200, json: async () => courseList };
    if (path.endsWith("/pathways/courses/advise")) return { ok: true, status: 200, json: async () => courseAdvice };
    return { ok: false, status: 404, json: async () => ({ detail: "Not found" }) };
  }));
}

async function manualCharacter() {
  stubApi();
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: /start your quest/i }));
  fireEvent.click(screen.getByText("Build my character", { selector: "strong" }).closest("button")!);
  fireEvent.change(screen.getByLabelText(/what should we call/i), { target: { value: "Jordan Lee" } });
  fireEvent.click(screen.getByRole("radio", { name: "College" }));
  fireEvent.click(screen.getByRole("button", { name: /04 Review/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /reviewed my character/ }));
  fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
  await screen.findByRole("heading", { name: /choose your pathfinder/i });
}

async function chooseBlueTrail() {
  fireEvent.click(screen.getByRole("button", { name: /use this character/i }));
  expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Choose Registered Nurses" }));
  fireEvent.click(screen.getByRole("button", { name: /see the trails to registered nurses/i }));
  expect(screen.getByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Choose the blue trail" }));
}

describe("landing page and unified onboarding", () => {
  it("introduces CareerQuest and its four-step journey", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /build your character/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Four steps. Your choices." })).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("opens both routes into the same editor", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /start your quest/i }));
    fireEvent.click(screen.getByText("Build my character", { selector: "strong" }).closest("button")!);
    expect(screen.getByRole("heading", { name: /meet your next chapter/i })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /back to options/i })[0]);
    fireEvent.click(screen.getByText("Build from my résumé", { selector: "strong" }).closest("button")!);
    expect(screen.getByRole("heading", { name: /meet your next chapter/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/choose a résumé/i)).toBeInTheDocument();
  });

  it("approves a minimal manual profile and lets the user edit it later", async () => {
    await manualCharacter();
    expect(screen.getAllByText("Jordan Lee")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /edit my character/i }));
    expect(screen.getByRole("heading", { name: /make it yours/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /edit basics/i }));
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("Jordan Lee");
  });

  it("continues with a confirmed profile to a destination, a trail, and the optional simulation", async () => {
    await manualCharacter();
    await chooseBlueTrail();
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try the optional simulation/i }));
    expect(screen.getByText(/Four-year nursing degree toward/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /co-lead the project/i }));
    expect(screen.getByRole("status")).toHaveTextContent(/build credibility/i);
    fireEvent.click(screen.getByRole("button", { name: /next decision/i }));
    expect(screen.getByText(/offer tradeoff/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View roadmap →" }));
    expect(screen.getByRole("heading", { name: "Your next 90 days." })).toBeInTheDocument();
    expect(screen.getByText(/Compare 3 real Registered Nurses opportunities/)).toBeInTheDocument();
  });

  it("saves the plan when a trail is chosen and keeps the profile out unless asked", async () => {
    await manualCharacter();
    await chooseBlueTrail();
    fireEvent.click(screen.getByRole("button", { name: /continue to semester check-in/i }));
    expect(screen.getByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(savedPlans().active).toBe(NURSE);
    expect(planFor(savedPlans(), NURSE)).toMatchObject({ soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [] });
    expect(savedPlans().profile).toBeUndefined();
    expect(window.localStorage.getItem(LEGACY_PLAN_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /continue to my roadmap/i }));
    expect(screen.getByRole("heading", { name: "Your next 90 days." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /back to check-in/i }));
    expect(screen.getByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
  });

  it("remembers the profile only when the box is ticked", async () => {
    await manualCharacter();
    const remember = screen.getByRole("checkbox", { name: /remember me on this device/i });
    expect(remember).not.toBeChecked();
    fireEvent.click(remember);
    await chooseBlueTrail();
    fireEvent.click(screen.getByRole("button", { name: /continue to semester check-in/i }));
    expect(savedPlans().profile?.name).toBe("Jordan Lee");
  });
});

describe("coming back to a saved plan", () => {
  const plan: SavedPlan = {
    saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_out_of_state",
    life_stage: "college", college_years_completed: 2, target_salary: 80000,
    checkins: [{ term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"] }],
  };
  const electrician: SavedPlan = {
    saved_at: "2026-08-01T12:00:00.000Z", soc: ELECTRICIAN, title: "Electricians", trail_id: "green", study: "public_in_state",
    life_stage: "college", college_years_completed: 0,
    checkins: [{ term: "Spring 2026", saved_at: "2026-01-12T12:00:00.000Z", load_credits: 12, picks: [], schedule: ["ELEC 101 Circuits"] }],
  };

  it("welcomes the student back and starts a check-in from the saved plan", async () => {
    seed(plan);
    stubApi();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    expect(screen.getByText(/Last check-in: Fall 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /start this semester’s check-in/i }));
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(screen.getByText("Fall 2026", { selector: "strong" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/checkin");
  });

  it("reopens the trail map with the saved choices", async () => {
    seed(plan);
    stubApi();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /see my trail map/i }));
    expect(await screen.findByRole("button", { name: "✓ Chosen trail" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /out-of-state public/i })).toBeChecked();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/pathways/trails"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ soc: NURSE, life_stage: "college", college_years_completed: 2, target_salary: 80000 });
  });

  it("asks before clearing a plan, and names what will be removed", () => {
    seed(plan);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    const confirm = screen.getByRole("group", { name: "Confirm removing this plan" });
    expect(confirm).toHaveTextContent("Remove your Registered Nurses plan from this device?");
    expect(confirm).toHaveTextContent("its 1 check-in (Fall 2026)");
    expect(within(confirm).getByRole("button", { name: "Keep my plan" })).toHaveFocus();
    expect(planFor(savedPlans(), NURSE)).not.toBeNull();
    fireEvent.click(within(confirm).getByRole("button", { name: "Keep my plan" }));
    expect(screen.queryByRole("group", { name: "Confirm removing this plan" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();
  });

  it("keeps each career's plan separate and lets the student switch between them", async () => {
    seed(plan, electrician);
    stubApi();
    render(<App />);
    expect(screen.getByText(/Your summit is/)).toHaveTextContent("Your summit is Registered Nurses");
    const others = screen.getByRole("heading", { name: "Your other saved plans" }).parentElement!;
    expect(within(others).getByText("Electricians")).toBeInTheDocument();
    expect(within(others).getByText(/1 check-in/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    expect(screen.getByRole("group", { name: "Confirm removing this plan" })).toHaveTextContent("Your other saved plan (Electricians) will stay.");
    fireEvent.click(screen.getByRole("button", { name: "Keep my plan" }));

    fireEvent.click(screen.getByRole("button", { name: "Switch to Electricians" }));
    expect(screen.getByText(/Your summit is/)).toHaveTextContent("Your summit is Electricians");
    expect(screen.getByText(/Last check-in: Spring 2026/)).toBeInTheDocument();
    expect(savedPlans().active).toBe(ELECTRICIAN);
    expect(planFor(savedPlans(), NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
    expect(planFor(savedPlans(), ELECTRICIAN)?.checkins.map((item) => item.term)).toEqual(["Spring 2026"]);

    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
    expect(screen.getByText(/Your summit is/)).toHaveTextContent("Your summit is Registered Nurses");
    expect(Object.keys(savedPlans().plans)).toEqual([NURSE]);
  });

  it("saves a check-in into the plan for the career on screen only", async () => {
    seed(plan, electrician);
    stubApi();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /start this semester’s check-in/i }));
    await screen.findByRole("heading", { name: /what to take next/i });
    fireEvent.change(screen.getByLabelText("Term"), { target: { value: "Spring 2027" } });
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));
    expect(await screen.findByText("Saved to your plan on this device.")).toBeInTheDocument();
    expect(planFor(savedPlans(), NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026", "Spring 2027"]);
    expect(planFor(savedPlans(), ELECTRICIAN)?.checkins.map((item) => item.term)).toEqual(["Spring 2026"]);
  });

  it("moves a plan saved by the first version to the new key", () => {
    window.localStorage.setItem(LEGACY_PLAN_KEY, JSON.stringify({ version: 1, ...plan }));
    render(<App />);
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    expect(screen.getByText(/Last check-in: Fall 2026/)).toBeInTheDocument();
    expect(window.localStorage.getItem(LEGACY_PLAN_KEY)).toBeNull();
    expect(planFor(savedPlans(), NURSE)?.checkins).toHaveLength(1);
  });

  it("says so when stored plans cannot be read, and never overwrites a newer version", () => {
    window.localStorage.setItem(PLANS_KEY, "{broken");
    render(<App />);
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /build your character/i })).toBeInTheDocument();
    expect(screen.getByText(/The plan saved on this device is damaged and can’t be opened/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove the damaged plan" }));
    expect(screen.queryByText(/damaged/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();

    cleanup();
    const newer = JSON.stringify({ version: 99, plans: { future: true } });
    window.localStorage.setItem(PLANS_KEY, newer);
    render(<App />);
    expect(screen.getByText(/A newer version of CareerQuest saved a plan on this device/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove the damaged plan" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).toBe(newer);
  });

  it("follows a plan saved in another tab", () => {
    seed(plan);
    render(<App />);
    expect(screen.queryByRole("heading", { name: "Your other saved plans" })).not.toBeInTheDocument();
    seed(plan, electrician);
    fireEvent(window, new StorageEvent("storage", { key: PLANS_KEY }));
    expect(screen.getByRole("heading", { name: "Your other saved plans" })).toBeInTheDocument();
    window.localStorage.removeItem(PLANS_KEY);
    fireEvent(window, new StorageEvent("storage", { key: PLANS_KEY }));
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
  });
});

describe("addresses, Back and reload", () => {
  it("gives each step its own address and follows the Back button", async () => {
    await manualCharacter();
    expect(window.location.hash).toBe("#/character");
    await chooseBlueTrail();
    expect(window.location.hash).toBe("#/trails");
    expect(document.title).toBe("Trail map · CareerQuest");
    window.history.replaceState(null, "", "#/destination");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toHaveFocus();
    expect(await screen.findByRole("button", { name: "✓ Chosen: Registered Nurses" })).toBeInTheDocument();
  });

  it("restores the same screen and the work on it after a reload", async () => {
    await manualCharacter();
    await chooseBlueTrail();
    reload();
    expect(screen.getByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "✓ Chosen trail" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue to semester check-in/i }));
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.change(screen.getByLabelText("Title for course 1"), { target: { value: "Human Anatomy and Physiology" } });
    reload();
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Paste the classes you can choose from")).toHaveValue("BIOL 201 Human Anatomy 4 credits");
    expect(screen.getByLabelText("Title for course 1")).toHaveValue("Human Anatomy and Physiology");
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(SESSION_KEY)).toContain("Human Anatomy and Physiology");
  });

  it("keeps an unconfirmed character draft through a reload", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /start your quest/i }));
    fireEvent.click(screen.getByText("Build my character", { selector: "strong" }).closest("button")!);
    fireEvent.change(screen.getByLabelText(/what should we call/i), { target: { value: "Jordan Lee" } });
    reload();
    expect(window.location.hash).toBe("#/build");
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("Jordan Lee");
    expect(window.localStorage.length).toBe(0);
  });

  it("sends a link to a later step back to the earliest step still to do, and says why", () => {
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(screen.getByRole("heading", { name: /how would you like to build your character/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("Build your character first.");
    expect(window.location.hash).toBe("#/start");
  });

  it("opens the saved plan when a later step is linked to directly", async () => {
    seed({ saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [] });
    stubApi();
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toBeNull();
  });

  it("asks for a trail again when the saved one is no longer offered", async () => {
    seed({ saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "black", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [] });
    stubApi();
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(await screen.findByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("The trail you saved isn’t offered for this career any more.");
    expect(screen.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
  });

  it("does not open a check-in for a career that has gone from the data", async () => {
    seed({ saved_at: "2026-09-01T12:00:00.000Z", soc: "99-9999.00", title: "Lamplighters", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [] });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ detail: "No O*NET occupation has that code." }) })));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /start this semester’s check-in/i }));
    expect(await screen.findByRole("heading", { name: "We can’t find this career in the career data." })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /what to take next/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pick another destination" }));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
  });

  it("shows the landing page for an address that is not a screen", () => {
    window.history.replaceState(null, "", "#/no-such-screen");
    render(<App />);
    expect(screen.getByRole("heading", { name: /build your character/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("That page doesn’t exist");
  });
});
