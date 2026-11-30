import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COURSE_TEXT_LIMIT } from "./api";
import { CheckInScreen, emptySession, type CheckinSession, type SaveResult } from "./CheckInScreen";
import type { CourseAdviceRequest, LifeStage, Trail } from "./contract";
import type { SavedCheckin } from "./storage";
import { blueTrail, courseAdvice, courseList, fakeFetch, milestones } from "./testData";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const lastTerm: SavedCheckin = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [{ title: "BIOL 101 Intro Biology", verdict: "priority" }], schedule: ["BIOL 101 Intro Biology"] };

const kept = (): SaveResult => ({ saved: true, dropped: [] });

type HarnessProps = {
  onSaveCheckin?: (checkin: SavedCheckin) => SaveResult;
  history?: SavedCheckin[];
  lifeStage?: LifeStage;
  trail?: Trail;
  startCredits?: number | null;
  years?: number;
  ticked?: string[];
  onPlan?: () => void;
};
function Harness({ onSaveCheckin = vi.fn(kept), history = [], lifeStage = "college", trail = blueTrail, startCredits = null, years = 0, ticked = [], onPlan = vi.fn() }: HarnessProps) {
  const [session, setSession] = useState<CheckinSession>(() => ({ ...emptySession(new Date(), lifeStage === "high_school" ? "classes" : "credits"), term: "Spring 2027" }));
  const [done, setDone] = useState<string[]>(ticked);
  const [credits, setCredits] = useState<number | null>(startCredits);
  return <>
    <CheckInScreen soc="29-1141.00" title="Registered Nurses" lifeStage={lifeStage} trail={trail} skills={["Listening"]} history={history}
      session={session} onSession={setSession} onSaveCheckin={onSaveCheckin} milestonesDone={done}
      onToggleMilestone={(id) => setDone((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])}
      yearsCompleted={years} credits={credits} onCredits={setCredits} onBack={vi.fn()} onPlan={onPlan} />
    <output data-testid="credits">{credits === null ? "none" : credits}</output>
    <output data-testid="ticked">{done.join(",")}</output>
  </>;
}
function calls(fragment: string) {
  return vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(fragment));
}
function body(fragment: string): unknown {
  return JSON.parse(String(calls(fragment)[0]?.[1]?.body));
}
/** A fetch that answers `routes` only when `release()` is called, to catch what happens while waiting. */
function slowFetch(routes: Record<string, unknown>) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const answer = fakeFetch(routes);
  return { fetch: vi.fn(async (url: string | URL | Request) => { await gate; return answer(url); }), release: () => release() };
}

describe("CheckInScreen", () => {
  it("goes from a pasted list to an editable list, a required tick, and advice", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList, "/courses/advise": courseAdvice })));
    const onSaveCheckin = vi.fn(kept);
    render(<Harness onSaveCheckin={onSaveCheckin} />);
    expect(screen.getByRole("button", { name: "Get advice" })).toBeDisabled();
    expect(screen.getByLabelText("Usual load, in credits")).toHaveValue(15);

    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    expect(await screen.findByDisplayValue("Human Anatomy")).toBeInTheDocument();
    expect(body("/courses/read-text")).toEqual({ text: "BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits", life_stage: "college" });
    expect(screen.getByText(/Read by matching the text/)).toBeInTheDocument();
    expect(screen.getByText("Added 2 courses.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Title for course 1"), { target: { value: "Human Anatomy I" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Required for my program: College Writing II" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add a course" }));
    fireEvent.change(screen.getByLabelText("Title for course 3"), { target: { value: "Yoga" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove Yoga" }));
    fireEvent.change(screen.getByLabelText(/Completed courses/), { target: { value: "BIOL 101 Intro Biology\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));

    expect(await screen.findByRole("heading", { name: "Advice for Spring 2027" })).toBeInTheDocument();
    const sent = body("/courses/advise") as CourseAdviceRequest;
    expect(sent).toEqual({
      soc: "29-1141.00", trail_rating: "blue", term: "Spring 2027", completed: ["BIOL 101 Intro Biology"], load: 15, load_unit: "credits", life_stage: "college", skills: ["Listening"],
      courses: [
        { id: "C1", code: "BIOL 201", title: "Human Anatomy I", credits: 4, details: null, required: false },
        { id: "C2", code: "ENGL 102", title: "College Writing II", credits: 3, details: null, required: true },
      ],
    });

    const picks = document.querySelector(".pw-picks") as HTMLElement;
    expect(within(picks).getAllByRole("listitem")).toHaveLength(2);
    expect(within(picks).getByText("Required")).toBeInTheDocument();
    expect(within(picks).getByText("Priority")).toBeInTheDocument();
    expect(within(picks).getByText("Builds knowledge nurses use every day.")).toBeInTheDocument();
    expect(within(picks).getByText("Biology")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Suggested schedule for Spring 2027" })).toBeInTheDocument();
    expect(screen.getByText("7 credits")).toBeInTheDocument();
    expect(screen.getByText("Which of these does the nursing program require?")).toBeInTheDocument();
    expect(screen.getByText("Confirm the order of sequence courses with the catalog.")).toBeInTheDocument();
    expect(screen.getByText(/Standard summary built from the data/)).toBeInTheDocument();
    expect(screen.getByText("Saved to your plan on this device.")).toBeInTheDocument();
    expect(onSaveCheckin).toHaveBeenCalledWith(expect.objectContaining({
      term: "Spring 2027", load_credits: 15, schedule: ["ENGL 102 College Writing II", "BIOL 201 Human Anatomy I"],
      picks: [{ title: "BIOL 201 Human Anatomy I", verdict: "priority" }, { title: "ENGL 102 College Writing II", verdict: "required" }],
    }));
  });

  it("names the model when one wrote the advice", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList, "/courses/advise": { ...courseAdvice, generated_by: "model", model: "Qwen" } })));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));
    expect(await screen.findByText(/Written by the class language model \(Qwen\)/)).toBeInTheDocument();
  });

  it("tells the student to paste instead when an image cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-image": { detail: "The vision model is not configured." } }, 500)));
    render(<Harness />);
    const upload = screen.getByLabelText(/Or upload a screenshot/);
    fireEvent.change(upload, { target: { files: [new File(["x"], "schedule.png", { type: "image/png" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Paste the list as text instead");
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/courses/read-image"));
    expect(call?.[1]?.body).toBeInstanceOf(FormData);
    fireEvent.change(upload, { target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a PNG, JPG, or WebP image.");
  });

  it("says so when no courses were found in the pasted text", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": { courses: [], method: "pattern", warnings: [] } })));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t find any courses in that text");
  });

  it("shows past check-ins and what changed since the last one", () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    render(<Harness history={[lastTerm]} />);
    expect(screen.getByRole("heading", { name: "Since your last check-in" })).toBeInTheDocument();
    expect(screen.getByText(/Last time \(Fall 2026, saved Sep 2, 2026\) you planned 1 class at a usual load of 15 credits\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /I finished these/ }));
    expect(screen.getByLabelText(/Completed courses/)).toHaveValue("BIOL 101 Intro Biology");
    expect(screen.getByText("1 of those is now in your completed list.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Past check-ins" })).toBeInTheDocument();
  });
  it("adds nothing when the same list is read again, and says so", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList })));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.change(screen.getByLabelText("Title for course 1"), { target: { value: "Human Anatomy (corrected)" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    expect(await screen.findByText(/2 courses already on your list/)).toBeInTheDocument();
    expect(screen.getByText("Added 0 courses.")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /Required for my program/ })).toHaveLength(2);
    expect(screen.getByLabelText("Title for course 1")).toHaveValue("Human Anatomy (corrected)");
  });

  it("never cuts a long paste without saying how much", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList })));
    render(<Harness />);
    const box = screen.getByLabelText("Paste the classes you can choose from");
    expect(box).not.toHaveAttribute("maxlength");
    expect(screen.getByText("We can read up to 20,000 characters at a time.")).toBeInTheDocument();
    const lines = Array.from({ length: 1200 }, (_, index) => `HIST ${1000 + index} History of something ${index}`);
    const text = lines.join("\n");
    fireEvent.change(box, { target: { value: text } });
    expect(box).toHaveValue(text);
    expect(screen.getByText(/won’t be read this time\. Nothing is deleted from the box\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    expect(await screen.findByText(/Only the first part was read/)).toBeInTheDocument();
    const sent = (body("/courses/read-text") as { text: string }).text;
    expect(sent.length).toBeLessThanOrEqual(COURSE_TEXT_LIMIT);
    expect(text.startsWith(sent)).toBe(true);
    expect(sent.endsWith(lines[sent.split("\n").length - 1])).toBe(true);
  });

  it("sends one request and saves one check-in however fast the button is pressed", async () => {
    const slow = slowFetch({ "/courses/read-text": courseList, "/courses/advise": courseAdvice });
    vi.stubGlobal("fetch", slow.fetch);
    const onSaveCheckin = vi.fn(kept);
    render(<Harness onSaveCheckin={onSaveCheckin} />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits" } });
    const read = screen.getByRole("button", { name: "Read my list" });
    fireEvent.click(read);
    fireEvent.click(read);
    expect(read).toHaveAttribute("aria-disabled", "true");
    expect(read).toHaveTextContent("Reading your list…");
    expect(screen.getByLabelText("Term")).toBeEnabled();
    slow.release();
    await screen.findByDisplayValue("Human Anatomy");
    expect(calls("/courses/read-text")).toHaveLength(1);
    const advise = screen.getByRole("button", { name: "Get advice" });
    fireEvent.click(advise);
    fireEvent.click(advise);
    await screen.findByRole("heading", { name: "Advice for Spring 2027" });
    expect(calls("/courses/advise")).toHaveLength(1);
    expect(onSaveCheckin).toHaveBeenCalledTimes(1);
  });

  it("says which term was dropped when the history is full, and when saving failed", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList, "/courses/advise": courseAdvice })));
    const onSaveCheckin = vi.fn((): SaveResult => ({ saved: true, dropped: ["Fall 2020"] }));
    render(<Harness onSaveCheckin={onSaveCheckin} />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));
    expect(await screen.findByText(/We keep your 12 most recent check-ins, so Fall 2020 was removed to make room\./)).toBeInTheDocument();
    onSaveCheckin.mockImplementation(() => ({ saved: false, dropped: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Get advice again" }));
    expect(await screen.findByText(/We couldn’t save this in your browser/)).toBeInTheDocument();
  });

  it("explains each kind of failure, keeps the list, and recovers on a second try", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList })));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    await screen.findByDisplayValue("Human Anatomy");

    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    fireEvent.click(screen.getByRole("button", { name: "Get advice" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We can’t reach the CareerQuest server.");
    expect(screen.getByRole("alert")).toHaveTextContent("Your list is still here.");
    expect(screen.getByDisplayValue("Human Anatomy")).toBeEnabled();

    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/advise": { detail: "careers.db is missing" } }, 503)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Career data isn’t built on this computer yet."));

    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/advise": { detail: "No O*NET occupation has that code." } }, 404)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("We can’t find this career in the career data."));

    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/advise": {} })));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong while getting advice."));

    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/advise": courseAdvice })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Advice for Spring 2027" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
