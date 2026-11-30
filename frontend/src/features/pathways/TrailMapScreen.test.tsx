import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdvisorPreference, Rating, StudyOption, Trail, TrailsRequest } from "./contract";
import { GENERIC_LABEL } from "./TrailCard";
import { TrailMapScreen } from "./TrailMapScreen";
import { blueTrail, fakeFetch, nurseCard, physicianCard, trailsResponse } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const advisor = {
  recommended_trail: "blue", generated_by: "template", model: null,
  facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
  points: [{ text: "Blue is the standard route.", facts: ["F1"] }, { text: "Green costs less in tuition.", facts: ["F1"] }],
};

function Harness({ onContinue = vi.fn(), targetSalary, onSwitch = vi.fn(), onBack = vi.fn() }: { onContinue?: (trail: Trail) => void; targetSalary?: number; onSwitch?: () => void; onBack?: () => void }) {
  const [study, setStudy] = useState<StudyOption>("public_in_state");
  const [years, setYears] = useState(0);
  const [selected, setSelected] = useState<Rating | null>(null);
  const [preference, setPreference] = useState<AdvisorPreference | null>(null);
  return <TrailMapScreen soc="29-1141.00" title="Registered Nurses" lifeStage="college" skills={["Listening"]} goal="" priorities={["Stability"]} targetSalary={targetSalary}
    study={study} yearsCompleted={years} selectedTrail={selected} preference={preference} onPreference={setPreference} cached={null} onLoaded={vi.fn()} onStudy={setStudy} onYears={setYears} onSelectTrail={setSelected}
    onSwitchDestination={onSwitch} onBack={onBack} onContinue={onContinue} onSimulation={vi.fn()} />;
}
function trailCalls(): TrailsRequest[] {
  return vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/trails")).map(([, init]) => JSON.parse(String(init?.body)) as TrailsRequest);
}

describe("TrailMapScreen", () => {
  it("reprices every trail when the study option changes, without refetching", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    const green = screen.getByRole("article", { name: "Associate degree first" });
    expect(within(blue).getByText("$47,800")).toBeInTheDocument();
    expect(within(blue).getByText("$55,600")).toBeInTheDocument();
    expect(within(green).getByText("$21,000–$30,000")).toBeInTheDocument();
    expect(within(green).getAllByText(/estimate/i).length).toBeGreaterThan(0);
    expect(within(green).getByText("Not counted")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Out-of-state public/ }));
    expect(within(blue).getByText("$127,520")).toBeInTheDocument();
    expect(within(blue).queryByText("$47,800")).not.toBeInTheDocument();
    expect(within(green).getAllByText("No figure")).toHaveLength(2);

    fireEvent.click(screen.getByRole("radio", { name: /Start at a community college/ }));
    expect(within(blue).getByText("$32,200")).toBeInTheDocument();
    expect(within(blue).getByText("Not counted")).toBeInTheDocument();
    expect(trailCalls()).toHaveLength(1);
    expect(trailCalls()[0]).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0 });
  });

  it("labels generic trails, exam and licence stages, and explains the ratings", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    const green = screen.getByRole("article", { name: "Associate degree first" });
    expect(within(green).getByText(GENERIC_LABEL)).toBeInTheDocument();
    expect(within(blue).queryByText(GENERIC_LABEL)).not.toBeInTheDocument();
    expect(within(blue).getByText("Blue square")).toBeInTheDocument();
    expect(within(green).getByText("Green circle")).toBeInTheDocument();
    expect(within(blue).getByText(/Exam/)).toBeInTheDocument();
    expect(within(blue).getByText(/Licence/)).toBeInTheDocument();
    expect(within(blue).getByText("Rules vary by state: confirm with your state board.")).toBeInTheDocument();
    expect(within(green).getByText("Paid")).toBeInTheDocument();
    expect(within(green).getByText("In about 2.5–3 years")).toBeInTheDocument();
    expect(screen.getByText("Green isn’t worse. It’s a gentler pace.")).toBeInTheDocument();
  });

  it("requires a chosen trail, then shows its cost beside the pay ladder", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    const onContinue = vi.fn();
    render(<Harness onContinue={onContinue} targetSalary={80000} />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Choose the blue trail" }));
    const ladder = screen.getByRole("region", { name: "Pay ladder: Registered Nurses" });
    expect(within(ladder).getByText("$103,400")).toBeInTheDocument();
    expect(within(ladder).getByText("$80K is typical for this job.")).toBeInTheDocument();
    expect(within(ladder).getAllByText("$94K").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Continue to semester check-in/ }));
    expect(onContinue).toHaveBeenCalledWith(blueTrail);
    expect(trailCalls()[0].target_salary).toBe(80000);
  });

  it("refetches when years of college completed changes", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    await waitFor(() => expect(trailCalls().at(-1)?.college_years_completed).toBe(1));
    expect(screen.getByRole("button", { name: "One year fewer" })).toBeEnabled();
  });

  it("handles top-coded pay and offers higher runs", async () => {
    const onSwitch = vi.fn();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": { ...trailsResponse, occupation: physicianCard, higher_runs: [nurseCard] } })));
    render(<Harness onSwitch={onSwitch} />);
    const ladder = await screen.findByRole("region", { name: /Pay ladder/ });
    expect(within(ladder).getByText("at least $239K")).toBeInTheDocument();
    expect(within(ladder).getByText(/doesn’t publish pay above a cap/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to Registered Nurses" }));
    expect(onSwitch).toHaveBeenCalledWith(nurseCard);
  });

  it("asks the advisor only on request and shows who wrote the answer", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse, "/pathways/advisor": advisor })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByText(/sends a short summary of your profile/)).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/advisor"))).toBe(false);
    // Nothing is preselected, so there is nothing to ask until the student picks a leaning.
    for (const name of ["Balanced", "Easiest pace", "Lowest cost", "Fastest"]) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Ask the advisor" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Lowest cost" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask the advisor" }));
    expect(await screen.findByText("Blue is the standard route.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "F1" })[0]).toHaveAttribute("title", "Blue trail: 4 years to first paycheck.");
    expect(screen.getByText(/Standard summary built from the data/)).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/advisor"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0, study: "public_in_state", preference: "cheapest", priorities: ["Stability"], skills: ["Listening"] });
  });

  it("survives an advisor reply of the wrong shape and recovers on a second try", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse, "/pathways/advisor": {} })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    fireEvent.click(screen.getByRole("button", { name: "Balanced" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask the advisor" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong while comparing the trails.");
    expect(screen.getByRole("article", { name: "Four-year nursing degree" })).toBeInTheDocument();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse, "/pathways/advisor": { ...advisor, points: [...advisor.points, ...advisor.points] } })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByText("Blue is the standard route.")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers another destination when the career is not in the data", async () => {
    const onBack = vi.fn();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": { detail: "No O*NET occupation has that code." } }, 404)));
    render(<Harness onBack={onBack} />);
    expect(await screen.findByRole("heading", { name: "We can’t find this career in the career data." })).toBeInTheDocument();
    expect(screen.queryByText(/Career data isn’t built/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pick another destination" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("says the server cannot be reached, then loads on a second try", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Harness />);
    expect(await screen.findByRole("heading", { name: "We can’t reach the CareerQuest server." })).toBeInTheDocument();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "Four-year nursing degree" })).toBeInTheDocument();
  });

  it("explains when career data is not built", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": { detail: "missing" }, "/careers/": { detail: "missing" } }, 503)));
    render(<Harness />);
    expect(await screen.findByText(/Career data isn’t built on this computer yet/)).toBeInTheDocument();
  });
});
