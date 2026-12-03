import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { clearCompareCache } from "./features/pathways/hooks";
import { LEGACY_PLAN_KEY, planFor, PLANS_KEY, readStore, type SavedPlan } from "./features/pathways/storage";
import { chatFromPlan, courseAdvice, courseList, destinationsResponse, trailsResponse } from "./features/pathways/testData";
import { SESSION_KEY } from "./session";

afterEach(() => {
  vi.unstubAllGlobals();
  clearCompareCache();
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
/** Open the home page the way the brand button does: its own address, not the bare site. */
function openHome() {
  window.history.replaceState(null, "", "#/");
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
    if (path.endsWith("/pathways/chat")) return { ok: true, status: 200, json: async () => chatFromPlan };
    return { ok: false, status: 404, json: async () => ({ detail: "Not found" }) };
  }));
}
const sent = (fragment: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(fragment)).map(([, init]) => JSON.parse(String(init?.body)));

/** The front door: three questions, then the destination screen. */
async function quickStart() {
  stubApi();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: "Get started" }));
  expect(screen.getByRole("heading", { name: "Three quick questions." })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/What should we call you/), { target: { value: "Jordan Lee" } });
  fireEvent.click(screen.getByRole("radio", { name: /^College/ }));
  fireEvent.click(screen.getByRole("button", { name: "Sophomore" }));
  fireEvent.change(screen.getByLabelText(/What are you into/), { target: { value: "biology, helping people" } });
  fireEvent.click(screen.getByRole("button", { name: /Show me careers/ }));
  await screen.findByRole("heading", { name: /choose your destination/i });
}

async function chooseBlueTrail() {
  fireEvent.click(await screen.findByRole("button", { name: "Choose Registered Nurses" }));
  fireEvent.click(screen.getByRole("button", { name: /see the trails to registered nurses/i }));
  expect(screen.getByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Choose the blue trail" }));
}

/** Choosing a trail opens the start line: cross it, then wait for the check-in screen. */
async function crossStartLine() {
  fireEvent.click(screen.getByRole("button", { name: /cross the start line/i }));
  await screen.findByRole("heading", { name: /what to take next/i }, { timeout: 3000 });
  expect(screen.queryByRole("dialog", { name: "On your marks." })).toBeNull();
}

describe("landing page and quick start", () => {
  it("introduces CareerQuest and its four stages", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /pick a destination/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your quest, in four stages." })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Choose how to start" })).getAllByRole("button").map((item) => item.textContent)).toEqual([
      expect.stringContaining("Plan a career path"), expect.stringContaining("Find my direction"),
    ]);
    expect(screen.getAllByRole("article").map((item) => within(item).getByRole("heading").textContent)).toEqual(["Destination", "Trail map", "Check-in", "My plan"]);
  });

  it("gets from three questions to the destination screen with a confirmed character", async () => {
    await quickStart();
    expect(window.location.hash).toBe("#/destination");
    const [approved] = sent("/characters/approve");
    expect(approved).toMatchObject({ schema_version: "2.0", name: "Jordan Lee", life_stage: "college", approval_status: "draft" });
    expect(approved.entries.map((entry: { category: string; title: string; status: string }) => [entry.category, entry.title, entry.status]))
      .toEqual([["interests", "biology", "confirmed"], ["interests", "helping people", "confirmed"]]);
    // The interests are part of the profile text that ranks careers.
    expect(sent("/pathways/destinations")[0]).toMatchObject({ profile_text: "biology\nhelping people" });
    expect(screen.getByText(/The list is ranked from what you’ve told us so far/)).toHaveTextContent("Jordan Lee · College");
  });

  it("says what is missing instead of sending a half-answered quick start", () => {
    stubApi();
    window.history.replaceState(null, "", "#/start");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Show me careers/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Add a name.");
    fireEvent.change(screen.getByLabelText(/What should we call you/), { target: { value: "Sam" } });
    fireEvent.click(screen.getByRole("radio", { name: /^High school/ }));
    fireEvent.click(screen.getByRole("button", { name: /Show me careers/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose your grade.");
    expect(sent("/characters/approve")).toEqual([]);
  });

  it("keeps the full builder as an optional extra that never blocks the plan", async () => {
    await quickStart();
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add more about me" }));
    expect(screen.getByRole("heading", { name: /meet your next chapter/i })).toBeInTheDocument();
    // The builder never asks for a resume: the quick start is the one place to upload one.
    expect(screen.queryByLabelText(/choose a resume/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/have a resume/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/what should we call/i)).toHaveValue("Jordan Lee");
    // Editing there does not un-confirm the character already in use.
    fireEvent.change(screen.getByLabelText(/what would you like to figure out/i), { target: { value: "Help people." } });
    fireEvent.click(screen.getAllByRole("button", { name: "← Back" })[0]);
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add more about me" }));
    expect(screen.getByLabelText(/what would you like to figure out/i)).toHaveValue("Help people.");
    fireEvent.click(screen.getByRole("button", { name: /04 Review/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /reviewed my character/ }));
    fireEvent.click(screen.getByRole("button", { name: /confirm my character/i }));
    // A plain confirmation: the name, the summary, one way on. Nothing to "choose".
    await screen.findByRole("heading", { name: "You’re all set, Jordan Lee." });
    expect(screen.queryByText(/pathfinder/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /choose a destination/i }));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
  });

  it("goes destination, trail map, check-in, My plan, and saves the plan when a trail is chosen", async () => {
    await quickStart();
    await chooseBlueTrail();
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();
    expect(sent("/pathways/trails")[0]).toEqual({ soc: NURSE, life_stage: "college", college_years_completed: 1 });
    fireEvent.click(screen.getByRole("button", { name: /continue to this term’s check-in/i }));
    const startLine = screen.getByRole("dialog", { name: "On your marks." });
    expect(within(startLine).getByRole("button", { name: /home/i })).toBeInTheDocument();
    await crossStartLine();
    expect(savedPlans().active).toBe(NURSE);
    expect(planFor(savedPlans(), NURSE)).toMatchObject({ soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", living: "campus",
      life_stage: "college", college_years_completed: 1, milestones_done: [], shortlist: [], checkins: [] });
    expect(savedPlans().profile).toBeUndefined();
    expect(window.localStorage.getItem(LEGACY_PLAN_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /go to my plan/i }));
    expect(screen.getByRole("heading", { name: "Jordan Lee’s plan." })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/plan");
    expect(document.title).toBe("My plan · CareerQuest");
  });

  it("remembers the profile only when the box is ticked", async () => {
    await quickStart();
    const remember = screen.getByRole("checkbox", { name: /remember me on this device/i });
    expect(remember).not.toBeChecked();
    fireEvent.click(remember);
    await chooseBlueTrail();
    fireEvent.click(screen.getByRole("button", { name: /continue to this term’s check-in/i }));
    expect(savedPlans().profile?.name).toBe("Jordan Lee");
  });
});

describe("My plan, ticks, doubts and the chat", () => {
  const plan: SavedPlan = {
    saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_in_state", living: "campus",
    life_stage: "college", college_years_completed: 2, milestones_done: [], shortlist: [],
    checkins: [{ term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"],
      todo: ["class-prereqs", "experience-shadow", "money-fafsa"], ask: [{ who: "academic advisor", question: "Which of these does the nursing program require?" }] }],
  };

  it("lands a returning student on My plan, with three things to do and what was left from last time", async () => {
    seed({ ...plan, milestones_done: ["class-prereqs"] });
    stubApi();
    render(<App />);
    expect(await screen.findByRole("heading", { name: "My plan." })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/plan");
    const next = screen.getByRole("heading", { name: "Before your next check-in: three things" }).closest("section")!;
    expect(within(next).getAllByRole("checkbox").map((box) => box.id)).toEqual(["pw-next-experience-shadow", "pw-next-money-fafsa", "pw-next-application-program"]);
    expect(within(next).getByText(/At your Fall 2026 check-in you set out 3 things: 1 done, 2 still open/)).toBeInTheDocument();
    expect(within(next).getAllByText("From last time")).toHaveLength(2);
    expect(screen.getByText("1 of 6 done")).toBeInTheDocument();
    expect(screen.getByText("BIOL 201 Human Anatomy")).toBeInTheDocument();
    expect(screen.getByText("Which of these does the nursing program require?")).toBeInTheDocument();
    expect(screen.getByText(/General guidance written by the CareerQuest team, not an official source\./)).toBeInTheDocument();
  });

  it("saves a tick by milestone id, moves on to the next thing, and keeps it through a reload", async () => {
    seed(plan);
    stubApi();
    render(<App />);
    const next = (await screen.findByRole("heading", { name: "Before your next check-in: three things" })).closest("section")!;
    fireEvent.click(within(next).getByRole("checkbox", { name: "Finish anatomy and physiology" }));
    expect(planFor(savedPlans(), NURSE)?.milestones_done).toEqual(["class-prereqs"]);
    expect(within(next).queryByRole("checkbox", { name: "Finish anatomy and physiology" })).not.toBeInTheDocument();
    expect(within(next).getByRole("checkbox", { name: "Apply to the nursing program" })).toBeInTheDocument();
    reload();
    const all = (await screen.findByRole("heading", { name: "See every step as a list" })).closest("details")!;
    expect(within(all).getByRole("checkbox", { name: "Finish anatomy and physiology" })).toBeChecked();
    fireEvent.click(within(all).getByRole("checkbox", { name: "Finish anatomy and physiology" }));
    expect(planFor(savedPlans(), NURSE)?.milestones_done).toEqual([]);
  });

  it("starts a check-in from My plan, and opens compare with the current career pinned for doubts", async () => {
    seed(plan);
    stubApi();
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /start this term’s check-in/i }));
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(screen.getByText("Fall 2026", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /go to my plan/i }));
    fireEvent.click(await screen.findByRole("button", { name: "I’m having doubts" }));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Having doubts is part of choosing." })).toBeInTheDocument();
    const table = within(await screen.findByRole("table"));
    // The pinned career is named at once, before its trails have loaded.
    expect(table.getAllByRole("columnheader")[1]).toHaveTextContent("Registered NursesYour current plan");
    fireEvent.click(table.getByRole("button", { name: "Keep my plan" }));
    expect(await screen.findByRole("heading", { name: "My plan." })).toBeInTheDocument();
    expect(planFor(savedPlans(), NURSE)?.checkins).toHaveLength(1);
  });

  it("answers the six questions from the plan, hides typed questions while the model is off, and keeps the chat out of saved plans", async () => {
    seed(plan);
    stubApi();
    render(<App />);
    await screen.findByRole("heading", { name: "My plan." });
    fireEvent.click(screen.getByRole("button", { name: "Ask about my plan" }));
    const drawer = within(screen.getByRole("dialog", { name: "Ask about my plan" }));
    expect(drawer.getAllByRole("button").map((button) => button.textContent)).toEqual(["Close", "What should I do this term?", "Is it worth it?",
      "How much more does one trail cost than another?", "What will I really pay?", "Does my major matter?", "What if I don’t get in?"]);
    expect(drawer.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.click(drawer.getByRole("button", { name: "Is it worth it?" }));
    expect(await drawer.findByText(/The blue trail takes 4 years to the first paycheck in the field\./)).toBeInTheDocument();
    expect(drawer.getAllByText("Where this comes from")[0]).toBeInTheDocument();
    expect(drawer.getByText("What would my net price be after grants and scholarships?").closest("li")).toHaveTextContent("The financial aid office:");
    expect(drawer.getByText("From your plan: built from its facts. No language model was used.")).toBeInTheDocument();
    expect(drawer.getByText(/Typed questions need the class language model, which is off on this server/)).toBeInTheDocument();
    expect(drawer.queryByRole("textbox")).not.toBeInTheDocument();
    expect(sent("/pathways/chat")[0]).toEqual({ soc: NURSE, life_stage: "college", college_years_completed: 2, study: "public_in_state", living: "campus", history: [],
      trail_id: "blue", checkins: [{ term: "Fall 2026", picks: [] }], intent: "worth_it" });
    fireEvent.click(drawer.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).not.toContain("worth");
    expect(window.sessionStorage.getItem("careerquest.chat.v1")).toContain("Is it worth it?");
  });
});

describe("the home page with a saved plan", () => {
  const plan: SavedPlan = {
    saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue", study: "public_out_of_state", living: "campus",
    life_stage: "college", college_years_completed: 2, target_salary: 80000, milestones_done: [], shortlist: [],
    checkins: [{ term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy"] }],
  };
  const electrician: SavedPlan = {
    saved_at: "2026-08-01T12:00:00.000Z", soc: ELECTRICIAN, title: "Electricians", trail_id: "green", study: "public_in_state", living: "campus",
    life_stage: "college", college_years_completed: 0, milestones_done: [], shortlist: [],
    checkins: [{ term: "Spring 2026", saved_at: "2026-01-12T12:00:00.000Z", load_credits: 12, picks: [], schedule: ["ELEC 101 Circuits"] }],
  };

  it("welcomes the student back and opens the saved plan with its choices", async () => {
    seed(plan);
    stubApi();
    openHome();
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    expect(screen.getByText(/Last check-in: Fall 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /open my plan/i }));
    expect(await screen.findByRole("heading", { name: "My plan." })).toBeInTheDocument();
    expect(sent("/pathways/trails")[0]).toEqual({ soc: NURSE, life_stage: "college", college_years_completed: 2, target_salary: 80000 });
    expect(screen.getByText(/Priced for: out-of-state public, living on campus, 2 years of college done/)).toBeInTheDocument();
  });

  it("asks before clearing a plan, and names what will be removed", () => {
    seed(plan);
    openHome();
    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    const confirm = screen.getByRole("group", { name: "Confirm removing this plan" });
    expect(confirm).toHaveTextContent("Remove your Registered Nurses plan from this device?");
    expect(confirm).toHaveTextContent("its 1 check-in (Fall 2026)");
    expect(within(confirm).getByRole("button", { name: "Keep my plan" })).toHaveFocus();
    fireEvent.click(within(confirm).getByRole("button", { name: "Keep my plan" }));
    expect(planFor(savedPlans(), NURSE)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /clear my saved plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();
  });

  it("keeps each career's plan separate and lets the student switch between them", () => {
    seed(plan, electrician);
    stubApi();
    openHome();
    expect(screen.getByText(/Your summit is/)).toHaveTextContent("Your summit is Registered Nurses");
    fireEvent.click(screen.getByRole("button", { name: "Switch to Electricians" }));
    expect(screen.getByText(/Your summit is/)).toHaveTextContent("Your summit is Electricians");
    expect(savedPlans().active).toBe(ELECTRICIAN);
    expect(planFor(savedPlans(), NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026"]);
    expect(planFor(savedPlans(), ELECTRICIAN)?.checkins.map((item) => item.term)).toEqual(["Spring 2026"]);
  });

  it("saves a check-in into the plan for the career on screen only", async () => {
    seed(plan, electrician);
    stubApi();
    openHome();
    fireEvent.click(screen.getByRole("button", { name: /start this term’s check-in/i }));
    await screen.findByRole("heading", { name: /what to take next/i });
    fireEvent.change(screen.getByLabelText("Term"), { target: { value: "Spring 2027" } });
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));
    expect(await screen.findByText("Saved to your plan on this device.")).toBeInTheDocument();
    expect(sent("/pathways/courses/advise")[0]).toMatchObject({ load: 15, load_unit: "credits", life_stage: "college" });
    expect(planFor(savedPlans(), NURSE)?.checkins.map((item) => item.term)).toEqual(["Fall 2026", "Spring 2027"]);
    expect(planFor(savedPlans(), NURSE)?.checkins[1]).toMatchObject({ todo: ["class-prereqs", "experience-shadow", "money-fafsa"], ask: courseAdvice.ask });
    expect(planFor(savedPlans(), ELECTRICIAN)?.checkins.map((item) => item.term)).toEqual(["Spring 2026"]);
  });

  it("moves a plan saved by the first version to the new key", () => {
    const { living: _living, milestones_done: _done, shortlist: _list, ...old } = plan;
    void _living; void _done; void _list;
    window.localStorage.setItem(LEGACY_PLAN_KEY, JSON.stringify({ version: 1, ...old }));
    openHome();
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    expect(window.localStorage.getItem(LEGACY_PLAN_KEY)).toBeNull();
    expect(planFor(savedPlans(), NURSE)).toMatchObject({ living: "campus", milestones_done: [], shortlist: [] });
    expect(planFor(savedPlans(), NURSE)?.checkins).toHaveLength(1);
  });

  it("says so when stored plans cannot be read, and never overwrites a newer version", () => {
    window.localStorage.setItem(PLANS_KEY, "{broken");
    render(<App />);
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
    expect(screen.getByText(/The plan saved on this device is damaged and can’t be opened/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove the damaged plan" }));
    expect(window.localStorage.getItem(PLANS_KEY)).toBeNull();
    cleanup();
    const newer = JSON.stringify({ version: 99, plans: { future: true } });
    window.localStorage.setItem(PLANS_KEY, newer);
    render(<App />);
    expect(screen.getByText(/A newer version of CareerQuest saved a plan on this device/)).toBeInTheDocument();
    expect(window.localStorage.getItem(PLANS_KEY)).toBe(newer);
  });

  it("follows a plan saved in another tab", () => {
    seed(plan);
    openHome();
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
  const saved = (over: Partial<SavedPlan> = {}): SavedPlan => ({ saved_at: "2026-09-01T12:00:00.000Z", soc: NURSE, title: "Registered Nurses", trail_id: "blue",
    study: "public_in_state", living: "campus", life_stage: "college", college_years_completed: 0, milestones_done: [], shortlist: [], checkins: [], ...over });

  it("gives each step its own address and follows the Back button", async () => {
    await quickStart();
    await chooseBlueTrail();
    expect(window.location.hash).toBe("#/trails");
    expect(document.title).toBe("Trail map · CareerQuest");
    window.history.replaceState(null, "", "#/destination");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toHaveFocus();
    expect(await screen.findByRole("button", { name: "✓ Chosen: Registered Nurses" })).toBeInTheDocument();
  });

  it("restores the same screen and the work on it after a reload", async () => {
    await quickStart();
    await chooseBlueTrail();
    reload();
    expect(screen.getByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "✓ Chosen trail" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue to this term’s check-in/i }));
    await crossStartLine();
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.change(screen.getByLabelText("Title for course 1"), { target: { value: "Human Anatomy and Physiology" } });
    reload();
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Title for course 1")).toHaveValue("Human Anatomy and Physiology");
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(SESSION_KEY)).toContain("Human Anatomy and Physiology");
  });

  it("keeps half-typed quick-start answers through a reload", () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: "Get started" }));
    fireEvent.change(screen.getByLabelText(/What should we call you/), { target: { value: "Jordan Lee" } });
    fireEvent.click(screen.getByRole("radio", { name: /^High school/ }));
    reload();
    expect(window.location.hash).toBe("#/start");
    expect(screen.getByLabelText(/What should we call you/)).toHaveValue("Jordan Lee");
    expect(screen.getByRole("radio", { name: /^High school/ })).toBeChecked();
    expect(window.localStorage.length).toBe(0);
  });

  it("sends a link to a later step back to the quick start, and says why", () => {
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(screen.getByRole("heading", { name: "Three quick questions." })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("Three quick questions first.");
    expect(window.location.hash).toBe("#/start");
  });

  it("opens the saved plan when a later step, or a screen My plan replaced, is linked to directly", async () => {
    seed(saved());
    stubApi();
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(await screen.findByRole("heading", { name: /what to take next/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toBeNull();
    cleanup();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "#/roadmap");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "My plan." })).toBeInTheDocument();
  });

  it("asks for a trail again when the saved one is no longer offered", async () => {
    seed(saved({ trail_id: "black" }));
    stubApi();
    window.history.replaceState(null, "", "#/checkin");
    render(<App />);
    expect(await screen.findByRole("heading", { name: /trails to the summit/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("The trail you saved isn’t offered for this career any more.");
    expect(screen.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
  });

  it("does not open a plan for a career that has gone from the data", async () => {
    seed(saved({ soc: "99-9999.00", title: "Lamplighters" }));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ detail: "No O*NET occupation has that code." }) })));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "We can’t find this career in the career data." })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "My plan." })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pick another destination" }));
    expect(screen.getByRole("heading", { name: /choose your destination/i })).toBeInTheDocument();
  });

  it("shows the landing page for an address that is not a screen", () => {
    window.history.replaceState(null, "", "#/no-such-screen");
    render(<App />);
    expect(screen.getByRole("heading", { name: /pick a destination/i })).toBeInTheDocument();
    expect(document.querySelector(".pw-redirect")).toHaveTextContent("That page doesn’t exist");
  });
});
