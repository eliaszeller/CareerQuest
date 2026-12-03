import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdvisorPreference, DestinationCard, Grade, LifeStage, Living, Rating, StudyOption, Trail, TrailsRequest } from "./contract";
import { GENERIC_LABEL } from "./TrailCard";
import { TrailMapScreen } from "./TrailMapScreen";
import { blueTrail, fakeFetch, greenTrail, nurseCard, physicianCard, practicalNurseCard, trailsResponse } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const advisor = {
  recommended_trail: "blue", generated_by: "template", model: null,
  facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
  points: [{ text: "Blue is the standard route.", facts: ["F1"] }, { text: "Green costs less in tuition.", facts: ["F1"] }],
};
/** The same trails with a "my school" price on each, as the server sends them once a tuition is given. */
const withOwnSchool = { ...trailsResponse, trails: [blueTrail, greenTrail].map((trail) => ({ ...trail, costs: [...trail.costs,
  { study: "my_school" as const, label: "Your school, at the yearly tuition you entered", tuition: { low: 38000, high: 38000 }, living: { low: 55600, high: 55600 }, living_counted: true, estimate: false, note: null }] })) };

type HarnessProps = {
  onContinue?: (trail: Trail) => void;
  targetSalary?: number;
  onSwitch?: (card: DestinationCard) => void;
  onBack?: () => void;
  lifeStage?: LifeStage;
  startGrade?: Grade | null;
  onPlan?: (() => void) | null;
};
function Harness({ onContinue = vi.fn(), targetSalary, onSwitch = vi.fn(), onBack = vi.fn(), lifeStage = "college", startGrade = null, onPlan = null }: HarnessProps) {
  const [study, setStudy] = useState<StudyOption>("public_in_state");
  const [living, setLiving] = useState<Living>("campus");
  const [tuition, setTuition] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ years: number; credits: number | null }>({ years: 0, credits: null });
  const [grade, setGrade] = useState<Grade | null>(startGrade);
  const [selected, setSelected] = useState<Rating | null>(null);
  const [preference, setPreference] = useState<AdvisorPreference | null>(null);
  return <TrailMapScreen soc="29-1141.00" title="Registered Nurses" lifeStage={lifeStage} grade={grade} skills={["Listening"]} goal="" targetSalary={targetSalary}
    study={study} living={living} customTuition={tuition} yearsCompleted={progress.years} credits={progress.credits} selectedTrail={selected}
    preference={preference} onPreference={setPreference} cached={null} onLoaded={vi.fn()} onStudy={setStudy} onLiving={setLiving} onCustomTuition={setTuition}
    onProgress={setProgress} onGrade={setGrade} onSelectTrail={setSelected} onSwitchDestination={onSwitch} onBack={onBack} onContinue={onContinue} onPlan={onPlan} />;
}
function trailCalls(): TrailsRequest[] {
  return vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/trails")).map(([, init]) => JSON.parse(String(init?.body)) as TrailsRequest);
}
const openControls = () => fireEvent.click(screen.getByRole("button", { name: "Change" }));

describe("TrailMapScreen", () => {
  it("says what the prices are based on in one line, and keeps the controls behind Change", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByText("in-state public, living on campus, no college finished yet")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Out-of-state public/ })).not.toBeInTheDocument();
    const change = screen.getByRole("button", { name: "Change" });
    expect(change).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(change);
    expect(screen.getByRole("button", { name: "Done" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("radio", { name: /In-state public/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /On campus/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("radio", { name: /In-state public/ })).not.toBeInTheDocument();
  });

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
    expect(within(green).getByText(/Living costs are left out of this price\. That isn’t the same as free\./)).toBeInTheDocument();

    openControls();
    fireEvent.click(screen.getByRole("radio", { name: /Out-of-state public/ }));
    expect(within(blue).getByText("$127,520")).toBeInTheDocument();
    expect(within(blue).queryByText("$47,800")).not.toBeInTheDocument();
    expect(within(green).getAllByText("No figure")).toHaveLength(2);
    expect(screen.getByText("out-of-state public, living on campus, no college finished yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Start at a community college/ }));
    expect(within(blue).getByText("$32,200")).toBeInTheDocument();
    expect(within(blue).getByText("Not counted")).toBeInTheDocument();
    expect(trailCalls()).toHaveLength(1);
    expect(trailCalls()[0]).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0 });
  });

  it("puts the least demanding trail first and labels each stage kind, the application included", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    const green = screen.getByRole("article", { name: "Associate degree first" });
    // The server sent blue first; green has the lower effort_rank, so it leads.
    expect(screen.getAllByRole("article").map((card) => card.getAttribute("aria-labelledby"))).toEqual(["pw-trail-green", "pw-trail-blue"]);
    expect(within(green).getByText("The least demanding of these trails.")).toBeInTheDocument();
    expect(within(blue).getByText("The most demanding of these trails.")).toBeInTheDocument();
    expect(within(green).getByText(GENERIC_LABEL)).toBeInTheDocument();
    expect(within(blue).queryByText(GENERIC_LABEL)).not.toBeInTheDocument();
    expect(within(blue).getByText("✉ Application")).toBeInTheDocument();
    expect(within(blue).getByText("Apply to the nursing program")).toBeInTheDocument();
    expect(within(blue).getByText("✎ Exam")).toBeInTheDocument();
    expect(within(blue).getByText("★ Licence")).toBeInTheDocument();
    expect(within(blue).getAllByText(/Rules vary by state/).length).toBeGreaterThan(0);
    expect(within(green).getByText("Paid")).toBeInTheDocument();
    // Ratings are symbol and name, in the hill's caption and on every card.
    expect(screen.getByText("Green isn’t worse. It’s a gentler pace.")).toBeInTheDocument();
    expect(screen.getAllByText("Green circle").length).toBeGreaterThan(1);
    expect(screen.getByText("standard full-time")).toBeInTheDocument();
  });

  it("shows when full pay comes later than the first paycheck", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    const green = await screen.findByRole("article", { name: "Associate degree first" });
    expect(within(green).getByText("In about 2.5–3 years")).toBeInTheDocument();
    expect(within(green).getByText("Full pay in about 4–5 years")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Four-year nursing degree" })).queryByText(/Full pay/)).not.toBeInTheDocument();
  });

  it("keeps each card short, with the stages and trade-offs under one disclosure", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    const more = within(blue).getByText("More about this trail").closest("details")!;
    expect(more.open).toBe(false);
    // The glance: who it suits stays outside the disclosure; stages and trade-offs are inside it.
    expect(more.contains(within(blue).getByText("Best for:"))).toBe(false);
    for (const name of ["Stages", "What helps", "What it costs you"]) expect(within(more).getByRole("heading", { name, hidden: true })).toBeInTheDocument();
    expect(within(more).getByText("Workload")).toBeInTheDocument();
  });

  it("requires a chosen trail, then shows its cost beside the pay ladder", async () => {
    const onContinue = vi.fn();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness onContinue={onContinue} targetSalary={80000} />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByRole("button", { name: "Choose a trail to continue" })).toBeDisabled();
    expect(screen.getByText("Choose a trail above to see its cost beside the pay.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose the blue trail" }));
    const ladder = screen.getByRole("region", { name: /Pay ladder/ });
    expect(within(ladder).getByText("$103,400")).toBeInTheDocument();
    expect(within(ladder).getByText("$80K is typical for this job.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue to this term’s check-in/ }));
    expect(onContinue).toHaveBeenCalledWith(blueTrail);
    expect(trailCalls()[0]).toMatchObject({ target_salary: 80000 });
    // No way back to a plan that has not been saved yet.
    expect(screen.queryByRole("button", { name: "My plan" })).not.toBeInTheDocument();
  });

  it("offers the way back to a saved plan", async () => {
    const onPlan = vi.fn();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness onPlan={onPlan} />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    fireEvent.click(screen.getByRole("button", { name: "My plan" }));
    expect(onPlan).toHaveBeenCalledTimes(1);
  });

  it("takes credits or years as one answer, and sends years worked out at 30 credits a year", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    openControls();
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    await waitFor(() => expect(trailCalls().at(-1)).toMatchObject({ college_years_completed: 2 }));
    expect(screen.getByText("in-state public, living on campus, 2 years of college done")).toBeInTheDocument();
    expect(screen.getByLabelText("Credits completed")).toHaveAttribute("placeholder", "about 60");

    fireEvent.change(screen.getByLabelText("Credits completed"), { target: { value: "95" } });
    expect(screen.getByText("in-state public, living on campus, 95 college credits done")).toBeInTheDocument();
    await waitFor(() => expect(trailCalls().at(-1)).toMatchObject({ college_years_completed: 3 }));
    // The stepper takes over again, and the typed credits go.
    fireEvent.click(screen.getByRole("button", { name: "One year fewer" }));
    expect(screen.getByLabelText("Credits completed")).toHaveValue("");
    await waitFor(() => expect(trailCalls().at(-1)).toMatchObject({ college_years_completed: 2 }));
    fireEvent.change(screen.getByLabelText("Credits completed"), { target: { value: "lots" } });
    expect(screen.getByText(/Credits should be a whole number from 0 to 240/)).toBeInTheDocument();
    expect(screen.getByText("in-state public, living on campus, 2 years of college done")).toBeInTheDocument();
  });

  it("asks again when the student lives at home, and never calls it free", async () => {
    const home = { ...trailsResponse, trails: [{ ...blueTrail, costs: blueTrail.costs.map((cost) => ({ ...cost, living: { low: 0, high: 0 }, living_counted: false })) }] };
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as TrailsRequest;
      return { ok: true, status: 200, json: async () => body.living === "home" ? home : trailsResponse } as Response;
    }));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    openControls();
    fireEvent.click(screen.getByRole("radio", { name: /At home/ }));
    await waitFor(() => expect(trailCalls().at(-1)).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0, living: "home" }));
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    await waitFor(() => expect(within(blue).getByText("Not counted")).toBeInTheDocument());
    expect(within(blue).queryByText("$0")).not.toBeInTheDocument();
    expect(screen.getByText("in-state public, living at home, no college finished yet")).toBeInTheDocument();
    fireEvent.click(within(blue).getByRole("button", { name: "Choose the blue trail" }));
    expect(within(screen.getByRole("region", { name: /Pay ladder/ })).getByText("$47,800, living costs not counted")).toBeInTheDocument();
  });

  it("prices 'my school' only once a yearly tuition is entered", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as TrailsRequest;
      return { ok: true, status: 200, json: async () => typeof body.custom_tuition === "number" ? withOwnSchool : trailsResponse } as Response;
    }));
    render(<Harness />);
    const blue = await screen.findByRole("article", { name: "Four-year nursing degree" });
    openControls();
    expect(screen.getByRole("radio", { name: /My school/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/My school’s yearly tuition/), { target: { value: "9,500" } });
    await waitFor(() => expect(trailCalls().at(-1)).toMatchObject({ custom_tuition: 9500 }), { timeout: 3000 });
    // Once the server has priced it, it becomes the price shown.
    await waitFor(() => expect(screen.getByRole("radio", { name: /My school/ })).toBeChecked());
    expect(within(blue).getByText("$38,000")).toBeInTheDocument();
    expect(screen.getByText("my school at $9,500 a year, living on campus, no college finished yet")).toBeInTheDocument();
    // An amount we cannot price is said so, and not sent.
    fireEvent.change(screen.getByLabelText(/My school’s yearly tuition/), { target: { value: "a lot" } });
    expect(screen.getByText(/We haven’t used this amount/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("radio", { name: /In-state public/ })).toBeChecked(), { timeout: 3000 });
    expect(trailCalls().at(-1)).not.toHaveProperty("custom_tuition");
  });

  it("asks a high-school student for a grade, not for college credits", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness lifeStage="high_school" startGrade={11} />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByText("in-state public, living on campus, in grade 11")).toBeInTheDocument();
    expect(trailCalls()[0]).toEqual({ soc: "29-1141.00", life_stage: "high_school", college_years_completed: 0, grade: 11 });
    openControls();
    expect(screen.queryByLabelText("Credits completed")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grade 12" }));
    await waitFor(() => expect(trailCalls().at(-1)).toMatchObject({ grade: 12 }));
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

  it("keeps 'About this job' and the sources closed until asked for, with no milestones on this page", async () => {
    const onSwitch = vi.fn();
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse })));
    render(<Harness onSwitch={onSwitch} />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    const about = screen.getByRole("button", { name: /About this job/ });
    expect(about).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "A typical week includes" })).not.toBeInTheDocument();
    // Closed means not asked for: the skill match is not fetched yet.
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/careers/"))).toBe(false);
    expect(screen.queryByText("File the FAFSA")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    fireEvent.click(about);
    expect(screen.getByRole("heading", { name: "A typical week includes" })).toBeInTheDocument();
    expect(screen.getByText("Record patients' medical information and vital signs.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Majors that commonly lead here" })).toBeInTheDocument();
    expect(screen.getByText(/The direct route: it includes the clinical training\./)).toBeInTheDocument();
    expect(screen.getByText(/General guidance written by the CareerQuest team, not an official source\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How your skills match" })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/careers/search"))).toBe(true);
    expect(screen.getByRole("heading", { name: "If this doesn’t work out" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to Licensed Practical Nurses" }));
    expect(onSwitch).toHaveBeenCalledWith(practicalNurseCard);

    const sources = screen.getByRole("button", { name: /Assumptions and sources/ });
    expect(screen.queryByText("You have completed 0 years of college.")).not.toBeInTheDocument();
    fireEvent.click(sources);
    expect(screen.getByText("You have completed 0 years of college.")).toBeInTheDocument();
    expect(screen.getByText("Pay and outlook: U.S. Bureau of Labor Statistics.")).toBeInTheDocument();
  });

  it("leaves out the parts of 'About this job' the server has no data for", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": { ...trailsResponse, about: { tasks: [], majors: [], fallbacks: [], guidance_note: "" } } })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    fireEvent.click(screen.getByRole("button", { name: /About this job/ }));
    expect(screen.getByRole("heading", { name: "How your skills match" })).toBeInTheDocument();
    for (const name of ["A typical week includes", "Majors that commonly lead here", "If this doesn’t work out"]) expect(screen.queryByRole("heading", { name })).not.toBeInTheDocument();
  });

  it("asks the advisor only on request and shows who wrote the answer", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/pathways/trails": trailsResponse, "/pathways/advisor": advisor })));
    render(<Harness />);
    await screen.findByRole("article", { name: "Four-year nursing degree" });
    expect(screen.getByText(/Asking sends this career, the trails above and the skills in your profile/)).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/advisor"))).toBe(false);
    // Nothing is preselected, so there is nothing to ask until the student picks a leaning.
    for (const name of ["Balanced", "Easiest pace", "Lowest cost", "Fastest"]) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Ask the advisor" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Lowest cost" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask the advisor" }));
    expect(await screen.findByText("Blue is the standard route.")).toBeInTheDocument();
    // No fact numbers beside the points: the facts are plain sentences under one disclosure.
    expect(screen.queryByRole("link", { name: "F1" })).not.toBeInTheDocument();
    expect(within(screen.getByText("Where this comes from").closest("details")!).getByText("Blue trail: 4 years to first paycheck.")).toBeInTheDocument();
    expect(screen.getByText(/Standard summary built from the data/)).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/advisor"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ soc: "29-1141.00", life_stage: "college", college_years_completed: 0, study: "public_in_state", living: "campus", preference: "cheapest", priorities: [], skills: ["Listening"] });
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
