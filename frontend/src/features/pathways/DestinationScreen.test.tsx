import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyProfile, type CharacterProfile } from "../character/model";
import type { DestinationCard, DestinationsRequest } from "./contract";
import { defaultPrefs, DestinationScreen, type DestinationPrefs } from "./DestinationScreen";
import { blsSource, destinationsResponse, fakeFetch, nurseCard } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const profile: CharacterProfile = { ...emptyProfile(), name: "Maya", life_stage: "college", goal: "I want to help people.", approval_status: "approved", entries: [
  { id: "1", category: "skills", title: "Listening", details: "", source: "manual", status: "confirmed", evidence: null },
  { id: "2", category: "experience", title: "Hospital volunteer", details: "Greeted patients.", source: "manual", status: "confirmed", evidence: null },
] };

function Harness({ onContinue, who = profile, start = defaultPrefs() }: { onContinue: (card: DestinationCard) => void; who?: CharacterProfile; start?: DestinationPrefs }) {
  const [prefs, setPrefs] = useState<DestinationPrefs>(start);
  const [remember, setRemember] = useState(false);
  return <DestinationScreen profile={who} survey={null} prefs={prefs} onPrefs={setPrefs} selectedSoc={null} remember={remember} onRemember={setRemember}
    backLabel="← Back to character" onBack={vi.fn()} onOpenSurvey={vi.fn()} onContinue={onContinue} />;
}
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
    expect(screen.queryByRole("checkbox", { name: /Remember me/ })).not.toBeInTheDocument();
  });

  it("sends search, field, target salary, and schooling limit after a short pause", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    fireEvent.change(screen.getByLabelText("Search for a job"), { target: { value: "nur" } });
    fireEvent.change(screen.getByLabelText("Search for a job"), { target: { value: "nurse" } });
    fireEvent.click(screen.getByRole("button", { name: "Healthcare" }));
    fireEvent.change(screen.getByLabelText(/Pay I’m aiming for/), { target: { value: "80k" } });
    fireEvent.click(screen.getByRole("button", { name: /Bachelor’s/ }));
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ query: "nurse", field: "Healthcare", target_salary: 80000, max_education: "bachelors" }));
    expect(requests().some((request) => request.query === "nur")).toBe(false);
  });

  it("preselects no priorities and limits the student's own picks to three", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
    expect(defaultPrefs().priorities).toEqual([]);
    expect(screen.getByText("Optional · 0 of 3")).toBeInTheDocument();
    const fieldset = screen.getByRole("group", { name: /What matters most/ });
    expect(within(fieldset).queryByRole("button", { pressed: true })).not.toBeInTheDocument();
    for (const name of ["Stability", "Learning", "Income", "Creativity"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { name: "Income" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Creativity" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Optional · 3 of 3")).toBeInTheDocument();
    expect(screen.getByText("That’s three. Unselect one to pick another.")).toBeInTheDocument();
  });

  it("explains a pay target it cannot use and does not send it", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/destinations": destinationsResponse })));
    render(<Harness onContinue={vi.fn()} />);
    await screen.findByRole("heading", { name: "Registered Nurses" });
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
