import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { loadPlan, PLAN_KEY, savePlan, type SavedPlan } from "./features/pathways/storage";
import { destinationsResponse, trailsResponse } from "./features/pathways/testData";

afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

/** Approval echoes the profile back; the pathways routes answer with sample data. */
function stubApi() {
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/characters/approve")) return { ok: true, status: 200, json: async () => ({ ...JSON.parse(String(options?.body)), approval_status: "approved" }) };
    if (path.endsWith("/pathways/destinations")) return { ok: true, status: 200, json: async () => destinationsResponse };
    if (path.endsWith("/pathways/trails")) return { ok: true, status: 200, json: async () => trailsResponse };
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
    expect(window.localStorage.getItem(PLAN_KEY)).toBeNull();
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
    const saved = loadPlan();
    expect(saved).toMatchObject({ version: 1, soc: "29-1141.00", title: "Registered Nurses", trail_id: "blue", study: "public_in_state", life_stage: "college", college_years_completed: 0, checkins: [] });
    expect(saved?.profile).toBeUndefined();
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
    expect(loadPlan()?.profile?.name).toBe("Jordan Lee");
  });
});

describe("coming back to a saved plan", () => {
  const plan: SavedPlan = {
    version: 1, saved_at: "2026-09-01T12:00:00.000Z", soc: "29-1141.00", title: "Registered Nurses", trail_id: "blue", study: "public_out_of_state",
    life_stage: "college", college_years_completed: 2, target_salary: 80000,
    checkins: [{ term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"] }],
  };

  it("welcomes the student back and starts a check-in from the saved plan", () => {
    savePlan(plan);
    stubApi();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    expect(screen.getByText(/Last check-in: Fall 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /start this semester’s check-in/i }));
    expect(screen.getByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(screen.getByText("Fall 2026", { selector: "strong" })).toBeInTheDocument();
  });

  it("reopens the trail map with the saved choices", async () => {
    savePlan(plan);
    stubApi();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /see my trail map/i }));
    expect(await screen.findByRole("button", { name: "✓ Chosen trail" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /out-of-state public/i })).toBeChecked();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/pathways/trails"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 2, target_salary: 80000 });
  });

  it("clears the saved plan on request and ignores corrupt data", () => {
    savePlan(plan);
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLAN_KEY)).toBeNull();
    unmount();
    window.localStorage.setItem(PLAN_KEY, "{broken");
    render(<App />);
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /build your character/i })).toBeInTheDocument();
  });
});
