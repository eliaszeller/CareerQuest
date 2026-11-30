import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Rating, StudyOption, Trail, TrailsRequest } from "./contract";
import { GENERIC_LABEL } from "./TrailCard";
import { TrailMapScreen } from "./TrailMapScreen";
import { blueTrail, fakeFetch, nurseCard, physicianCard, trailsResponse } from "./testData";

afterEach(() => vi.unstubAllGlobals());

const advisor = {
  recommended_trail: "blue", generated_by: "template", model: null,
  facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
  points: [{ text: "Blue is the standard route.", facts: ["F1"] }, { text: "Green costs less in tuition.", facts: ["F1"] }],
};

function Harness({ onContinue = vi.fn(), targetSalary, onSwitch = vi.fn() }: { onContinue?: (trail: Trail) => void; targetSalary?: number; onSwitch?: () => void }) {
  const [study, setStudy] = useState<StudyOption>("public_in_state");
  const [years, setYears] = useState(0);
  const [selected, setSelected] = useState<Rating | null>(null);
  return <TrailMapScreen soc="29-1141.00" title="Registered Nurses" lifeStage="college" skills={["Listening"]} goal="" priorities={["Stability"]} targetSalary={targetSalary}
    study={study} yearsCompleted={years} selectedTrail={selected} cached={null} onLoaded={vi.fn()} onStudy={setStudy} onYears={setYears} onSelectTrail={setSelected}
    onSwitchDestination={onSwitch} onBack={vi.fn()} onContinue={onContinue} onSimulation={vi.fn()} />;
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
    fireEvent.click(screen.getByRole("button", { name: "Lowest cost" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask the advisor" }));
    expect(await screen.findByText("Blue is the standard route.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "F1" })[0]).toHaveAttribute("title", "Blue trail: 4 years to first paycheck.");
    expect(screen.getByText(/Standard summary built from the data/)).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/advisor"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0, study: "public_in_state", preference: "cheapest", priorities: ["Stability"], skills: ["Listening"] });
  });

  it("explains when career data is not built", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": { detail: "missing" }, "/careers/": { detail: "missing" } }, 503)));
    render(<Harness />);
    expect(await screen.findByText(/Career data isn’t built on this computer yet/)).toBeInTheDocument();
  });
});
