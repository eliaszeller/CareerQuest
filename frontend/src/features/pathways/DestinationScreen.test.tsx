import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyProfile, type CharacterProfile } from "../character/model";
import type { DestinationsRequest, TrailsRequest, TrailsResponse } from "./contract";
import { defaultPrefs, DestinationScreen, type DestinationPrefs } from "./DestinationScreen";
import { clearCompareCache } from "./hooks";
import { blsSource, blueTrail, destinationsResponse, fakeFetch, greenTrail, lawyerCard, nurseCard, physicianCard, trailsResponse } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); clearCompareCache(); });

const profile: CharacterProfile = { ...emptyProfile(), name: "Maya", life_stage: "college", goal: "I want to help people.", approval_status: "approved", entries: [
  { id: "1", category: "skills", title: "Listening", details: "", source: "manual", status: "confirmed", evidence: null },
  { id: "2", category: "experience", title: "Hospital volunteer", details: "Greeted patients.", source: "manual", status: "confirmed", evidence: null },
] };

type HarnessProps = {
  onContinue: (card: { soc: string; title: string }) => void;
  who?: CharacterProfile;
  start?: DestinationPrefs;
  compare?: string[];
  pinned?: { soc: string; title: string } | null;
  onKeepPlan?: () => void;
  onAddMore?: () => void;
};
function Harness({ onContinue, who = profile, start = defaultPrefs(), compare = [], pinned = null, onKeepPlan = vi.fn(), onAddMore = vi.fn() }: HarnessProps) {
  const [prefs, setPrefs] = useState<DestinationPrefs>(start);
  const [remember, setRemember] = useState(false);
  const [shortlist, setShortlist] = useState<string[]>(compare);
  return <>
    <DestinationScreen profile={who} survey={null} prefs={prefs} onPrefs={setPrefs} selectedSoc={null} shortlist={shortlist} onShortlist={setShortlist} pinned={pinned}
      compareBase={{ life_stage: "college", college_years_completed: 1, living: "campus", custom_tuition: null, grade: null }} study="public_in_state"
      pricedFor="in-state public, living on campus, 1 year of college done" remember={remember} onRemember={setRemember}
      backLabel="← Back home" onBack={vi.fn()} onOpenSurvey={vi.fn()} onAddMore={onAddMore} onContinue={onContinue} onKeepPlan={onKeepPlan} />
    <output data-testid="shortlist">{shortlist.join(",")}</output>
  </>;
}
/** Answers /destinations with `cards` and /trails with the trails of whichever career was asked for. */
function careerFetch(cards = [nurseCard, physicianCard, lawyerCard], failing: string[] = []) {
  const plans: Record<string, TrailsResponse> = {
    [nurseCard.soc]: trailsResponse,
    [physicianCard.soc]: { ...trailsResponse, occupation: physicianCard, trails: [{ ...blueTrail, name: "Straight through", years_to_start: { low: 7, high: 7 }, years_to_full_pay: { low: 11, high: 11 } }] },
    // No blue trail to this one: the table falls back to the least demanding trail and says so.
    [lawyerCard.soc]: { ...trailsResponse, occupation: lawyerCard, trails: [greenTrail] },
  };
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/destinations")) return { ok: true, status: 200, json: async () => ({ ...destinationsResponse, results: cards }) } as Response;
    const body = JSON.parse(String(init?.body)) as TrailsRequest;
    if (failing.includes(body.soc) || !plans[body.soc]) return { ok: false, status: 500, json: async () => ({ detail: "boom" }) } as Response;
    return { ok: true, status: 200, json: async () => plans[body.soc] } as Response;
  });
}
const trailCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/trails")).map(([, init]) => JSON.parse(String(init?.body)) as TrailsRequest);
function requests(): DestinationsRequest[] {
  return vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/destinations")).map(([, init]) => JSON.parse(String(init?.body)) as DestinationsRequest);
}

describe("DestinationScreen", () => {
  it("renders career cards from the API and sends the profile", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    const onContinue = vi.fn();
    render(<Harness onContinue={onContinue} />);
    expect(await screen.findByRole("heading", { name: "Registered Nurses" })).toBeInTheDocument();
    const card = screen.getByRole("heading", { name: "Registered Nurses" }).closest("article")!;
    expect(within(card).getByText("Bachelor's degree")).toBeInTheDocument();
    expect(within(card).getByText("$94K")).toBeInTheDocument();
    expect(within(card).getByText(/Growing faster than average/)).toBeInTheDocument();
    expect(within(card).getByText(/about 194,500 openings a year/)).toBeInTheDocument();
    expect(within(card).getByText("Matches your character")).toBeInTheDocument();
    expect(within(card).getByText("$80K is typical for this job.")).toBeInTheDocument();
    expect(screen.queryByText(/general list/i)).not.toBeInTheDocument();

    const [first] = requests();
    expect(first.profile_text).toBe("I want to help people.\nListening\nHospital volunteer: Greeted patients.");
    expect(first.skills).toEqual(["Listening"]);
    expect(first).not.toHaveProperty("query");
    expect(first).not.toHaveProperty("survey_scores");
    expect(first).not.toHaveProperty("target_salary");

    expect(screen.getByRole("button", { name: "Choose a career to continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Choose Registered Nurses" }));
    fireEvent.click(screen.getByRole("button", { name: /See the trails to Registered Nurses/ }));
    expect(onContinue).toHaveBeenCalledWith(nurseCard);
  });

  it("offers the full builder as an extra, not a step, and says whose list this is", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    const onAddMore = vi.fn();
    render(<Harness onContinue={vi.fn()} onAddMore={onAddMore} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    // Everything optional waits under one closed "Refine": the default view is search, fields and results.
    expect(screen.getByRole("button", { name: /Refine/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText(/Pay I’m aiming for/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add more about me" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    expect(screen.getByText(/The list is ranked from what you’ve told us so far/)).toHaveTextContent("Maya · College.");
    fireEvent.click(screen.getByRole("button", { name: "Add more about me" }));
    expect(onAddMore).toHaveBeenCalledTimes(1);
    // The old three-way "how sure are you" switch and the priorities picker are gone.
    expect(screen.queryByRole("button", { name: "I know the job" })).not.toBeInTheDocument();
    expect(screen.queryByText(/What matters most/)).not.toBeInTheDocument();
  });

  it("shows a career over the schooling limit, flagged, with the server's note", async () => {
    const note = "“lawyer” matched 1 job, but it needs more schooling than your limit of a bachelor’s degree.";
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": { ...destinationsResponse, results: [lawyerCard], note } })));
    render(<Harness onContinue={vi.fn()} start={{ ...defaultPrefs(), query: "lawyer", maxEducation: "bachelors" }} />);
    const card = (await screen.findByRole("heading", { name: "Lawyers" })).closest("article")!;
    expect(within(card).getByText(/Over your schooling limit\. It needs: Doctoral or professional degree\./)).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing matched those choices/)).not.toBeInTheDocument();
    // It can still be chosen: the limit is the student's to change.
    expect(within(card).getByRole("button", { name: "Choose Lawyers" })).toBeEnabled();
    // A filter that is in use is never applied out of sight.
    expect(screen.getByRole("button", { name: /Refine/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows top-coded pay as a floor and says when pay is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": { ...destinationsResponse, results: [...destinationsResponse.results, { ...nurseCard, soc: "47-2111.00", title: "Electricians", pay: null, outlook: null, salary_check: null }] } })));
    render(<Harness onContinue={vi.fn()} />);
    expect(await screen.findByText("at least $239K")).toBeInTheDocument();
    expect(screen.getByText("Pay not available")).toBeInTheDocument();
  });

  it("labels a generic list and explains how to improve it", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": { results: [nurseCard], generic: true, note: "This is a general list until you add a profile or take the survey.", source: blsSource } })));
    render(<Harness onContinue={vi.fn()} who={emptyProfile()} />);
    expect(await screen.findByText("This is a general list until you add a profile or take the survey.")).toBeInTheDocument();
    expect(requests()[0]).not.toHaveProperty("profile_text");
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    expect(screen.queryByRole("checkbox", { name: /Remember me/ })).not.toBeInTheDocument();
  });

  it("sends search, field, target salary, and schooling limit after a short pause", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    fireEvent.change(screen.getByLabelText("Search for a job"), { target: { value: "nur" } });
    fireEvent.change(screen.getByLabelText("Search for a job"), { target: { value: "nurse" } });
    fireEvent.click(screen.getByRole("button", { name: "Healthcare" }));
    expect(screen.getByRole("button", { name: /Refine/ })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    fireEvent.change(screen.getByLabelText(/Pay I’m aiming for/), { target: { value: "80k" } });
    fireEvent.click(screen.getByRole("button", { name: /Bachelor’s/ }));
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ query: "nurse", field: "Healthcare", target_salary: 80000, max_education: "bachelors" }));
    expect(requests().some((request) => request.query === "nur")).toBe(false);
  });

  it("shortlists up to three careers and compares them on the standard trail", async () => {
    vi.stubGlobal("fetch", careerFetch());
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    expect(screen.queryByRole("heading", { name: "Compare" })).not.toBeInTheDocument();
    expect(trailCalls()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Compare Registered Nurses" }));
    expect(screen.getByRole("button", { name: "Compare Registered Nurses" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Add one or two more careers/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compare General Internal Medicine Physicians" }));
    const table = within(screen.getByRole("table"));
    expect(await table.findByText("In about 7 years")).toBeInTheDocument();
    expect(screen.getByTestId("shortlist")).toHaveTextContent("29-1141.00,29-1216.00");

    const row = (name: string) => within(table.getByRole("rowheader", { name }).closest("tr")!).getAllByRole("cell").map((cell) => cell.textContent);
    expect(table.getAllByRole("columnheader").slice(1).map((cell) => cell.textContent)).toEqual(["Registered Nurses■Blue trail", "General Internal Medicine Physicians■Blue trail"]);
    expect(row("Median pay")).toEqual(["$94KBLS 2024, national", "at least $239KBLS 2024, national"]);
    expect(row("Entry schooling")).toEqual(["Bachelor's degree", "Doctoral or professional degree"]);
    expect(row("First paycheck in the field")).toEqual(["In about 4 years", "In about 7 yearsFull pay in about 11 years"]);
    expect(row("Tuition and fees")).toEqual(["$47,800", "$47,800"]);
    expect(row("Outlook")[1]).toBe("Not available");
    expect(screen.getByText(/priced for: in-state public, living on campus, 1 year of college done/)).toBeInTheDocument();

    // One /trails call per career, for the student as they are, with no target salary.
    expect(trailCalls()).toEqual([
      { soc: "29-1141.00", life_stage: "college", college_years_completed: 1 },
      { soc: "29-1216.00", life_stage: "college", college_years_completed: 1 },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Compare Lawyers" }));
    expect(await table.findByText("In about 2.5–3 years")).toBeInTheDocument();
    // The third career costs one more request, not three.
    expect(trailCalls()).toHaveLength(3);
    expect(table.getAllByRole("columnheader")[3]).toHaveTextContent("Lawyers●Green trail");
    expect(screen.getByText(/or the least demanding trail where a job has no blue one/)).toBeInTheDocument();
    expect(row("Tuition and fees")[2]).toBe("$21,000–$30,000Estimate");
    expect(screen.getByText(/You’re comparing three careers/)).toBeInTheDocument();
  });

  it("stops at three, and takes a career out again", async () => {
    const fourth = { ...nurseCard, soc: "47-2111.00", title: "Electricians" };
    vi.stubGlobal("fetch", careerFetch([nurseCard, physicianCard, lawyerCard, fourth]));
    render(<Harness onContinue={vi.fn()} compare={["29-1141.00", "29-1216.00", "23-1011.00"]} />);
    await screen.findByRole("heading", { name: "Electricians" });
    expect(screen.getByRole("button", { name: "Compare Electricians" })).toBeDisabled();
    const table = within(screen.getByRole("table"));
    fireEvent.click(await table.findByRole("button", { name: "Remove Lawyers from compare" }));
    expect(screen.getByTestId("shortlist")).toHaveTextContent("29-1141.00,29-1216.00");
    expect(screen.getByRole("button", { name: "Compare Electricians" })).toBeEnabled();
    // The card's own toggle takes it out too.
    fireEvent.click(screen.getByRole("button", { name: "Compare Registered Nurses" }));
    expect(screen.getByTestId("shortlist")).toHaveTextContent("29-1216.00");
  });

  it("goes to the trails of a compared career, and says so when one could not be loaded", async () => {
    vi.stubGlobal("fetch", careerFetch(undefined, ["29-1216.00"]));
    const onContinue = vi.fn();
    render(<Harness onContinue={onContinue} compare={["29-1141.00", "29-1216.00"]} />);
    const table = within(await screen.findByRole("table"));
    expect(await table.findAllByText("Not loaded")).toHaveLength(2);
    // What the card already told us is still shown.
    expect(table.getByText("at least $239K")).toBeInTheDocument();
    fireEvent.click(table.getByRole("button", { name: "Open trails for Registered Nurses" }));
    expect(onContinue).toHaveBeenCalledWith({ soc: "29-1141.00", title: "Registered Nurses" });
    vi.stubGlobal("fetch", careerFetch());
    fireEvent.click(table.getByRole("button", { name: /Try again/ }));
    expect(await table.findByText("In about 7 years")).toBeInTheDocument();
    expect(table.queryByText("Not loaded")).not.toBeInTheDocument();
  });

  it("pins the current career when the student arrives with doubts", async () => {
    vi.stubGlobal("fetch", careerFetch());
    const onKeepPlan = vi.fn();
    render(<Harness onContinue={vi.fn()} pinned={{ soc: "29-1141.00", title: "Registered Nurses" }} onKeepPlan={onKeepPlan} />);
    expect(screen.getByRole("heading", { name: "Having doubts is part of choosing." })).toBeInTheDocument();
    expect(screen.getByText(/Nothing changes unless you choose a different one/)).toBeInTheDocument();
    const table = within(await screen.findByRole("table"));
    expect(await table.findByText("In about 4 years")).toBeInTheDocument();
    expect(table.getAllByRole("columnheader")[1]).toHaveTextContent("Registered NursesYour current plan");
    // The pinned career cannot be taken out of the table, from the table or from its card.
    expect(table.queryByRole("button", { name: /Remove Registered Nurses/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Compare Registered Nurses" }));
    expect(table.getAllByRole("columnheader")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Compare Lawyers" }));
    expect(screen.getByTestId("shortlist")).toHaveTextContent("29-1141.00,23-1011.00");
    fireEvent.click(table.getByRole("button", { name: "Keep my plan" }));
    expect(onKeepPlan).toHaveBeenCalledTimes(1);
  });

  it("explains a pay target it cannot use and does not send it", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    const pay = screen.getByLabelText(/Pay I’m aiming for/);
    for (const [typed, reason] of [["0", /above zero/], ["-5", /can’t be negative/], ["lots", /numbers only/], ["3000000", /up to \$2,000,000 a year/]] as const) {
      fireEvent.change(pay, { target: { value: typed } });
      expect(await screen.findByText(reason, undefined, { timeout: 3000 })).toHaveTextContent("We haven’t used this amount.");
      expect(pay).toHaveAttribute("aria-invalid", "true");
    }
    expect(requests().some((request) => "target_salary" in request)).toBe(false);
    fireEvent.change(pay, { target: { value: "$80,000" } });
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ target_salary: 80000 }));
    expect(pay).not.toHaveAttribute("aria-invalid");
    fireEvent.blur(pay);
    expect(pay).toHaveValue("80,000");
  });

  it("does not search on a single letter", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    fireEvent.change(screen.getByLabelText("Search for a job"), { target: { value: "n" } });
    expect(await screen.findByText("Type at least two letters to search.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Careers to consider" })).toBeInTheDocument();
    expect(requests().some((request) => "query" in request)).toBe(false);
  });

  it("remembers which card was picked through its prefs", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    const onContinue = vi.fn();
    render(<Harness onContinue={onContinue} start={{ ...defaultPrefs(), picked: "29-1216.00" }} />);
    expect(await screen.findByRole("button", { name: "✓ Chosen: General Internal Medicine Physicians" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /See the trails to General Internal Medicine Physicians/ }));
    expect(onContinue).toHaveBeenCalledWith(destinationsResponse.results[1]);
  });

  it("tells an unreachable server from a broken reply, and tries again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Harness onContinue={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "We can’t reach the CareerQuest server." })).toBeInTheDocument();
    expect(screen.queryByText(/Career data isn’t built/)).not.toBeInTheDocument();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": {} })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Something went wrong while looking up careers." })).toBeInTheDocument();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Registered Nurses" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("explains empty results and data that is not built", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": { ...destinationsResponse, results: [] } })));
    const { unmount } = render(<Harness onContinue={vi.fn()} />);
    expect(await screen.findByText(/Nothing matched those choices/)).toBeInTheDocument();
    unmount();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": { detail: "careers.db is missing" } }, 503)));
    render(<Harness onContinue={vi.fn()} />);
    expect(await screen.findByText(/Career data isn’t built on this computer yet/)).toBeInTheDocument();
    expect(screen.getByText("python scripts/setup_data.py")).toBeInTheDocument();
    expect(screen.queryByText(/can’t reach the CareerQuest server/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
