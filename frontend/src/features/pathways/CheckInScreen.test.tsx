import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckInScreen, emptySession, type CheckinSession } from "./CheckInScreen";
import type { CourseAdviceRequest } from "./contract";
import type { SavedCheckin } from "./storage";
import { courseAdvice, courseList, fakeFetch } from "./testData";

afterEach(() => vi.unstubAllGlobals());

const lastTerm: SavedCheckin = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [{ title: "BIOL 101 Intro Biology", verdict: "priority" }], schedule: ["BIOL 101 Intro Biology"] };

function Harness({ onSaveCheckin = vi.fn(() => true), history = [] }: { onSaveCheckin?: (checkin: SavedCheckin) => boolean; history?: SavedCheckin[] }) {
  const [session, setSession] = useState<CheckinSession>(() => ({ ...emptySession(), term: "Spring 2027" }));
  return <CheckInScreen soc="29-1141.00" title="Registered Nurses" trailRating="blue" trailName="Four-year nursing degree" skills={["Listening"]} history={history}
    session={session} onSession={setSession} onSaveCheckin={onSaveCheckin} onBack={vi.fn()} onSheet={vi.fn()} onRoadmap={vi.fn()} />;
}
function body(fragment: string): unknown {
  const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith(fragment));
  return JSON.parse(String(call?.[1]?.body));
}

describe("CheckInScreen", () => {
  it("goes from a pasted list to an editable list, a required tick, and advice", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ "/courses/read-text": courseList, "/courses/advise": courseAdvice })));
    const onSaveCheckin = vi.fn(() => true);
    render(<Harness onSaveCheckin={onSaveCheckin} />);
    expect(screen.getByRole("button", { name: "Get advice" })).toBeDisabled();
    expect(screen.getByLabelText("Usual load, in credits")).toHaveValue(15);

    fireEvent.change(screen.getByLabelText("Paste the classes you can choose from"), { target: { value: "BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my list" }));
    expect(await screen.findByDisplayValue("Human Anatomy")).toBeInTheDocument();
    expect(body("/courses/read-text")).toEqual({ text: "BIOL 201 Human Anatomy 4 credits\nENGL 102 College Writing II 3 credits" });
    expect(screen.getByText(/Read by matching course codes/)).toBeInTheDocument();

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
      soc: "29-1141.00", trail_rating: "blue", term: "Spring 2027", completed: ["BIOL 101 Intro Biology"], load_credits: 15, skills: ["Listening"],
      courses: [
        { id: "C1", code: "BIOL 201", title: "Human Anatomy I", credits: 4, required: false },
        { id: "C2", code: "ENGL 102", title: "College Writing II", credits: 3, required: true },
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
    expect(screen.getByText(/Last time \(Fall 2026, saved Sep 2, 2026\) you planned 1 course at about 15 credits\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /I finished these/ }));
    expect(screen.getByLabelText(/Completed courses/)).toHaveValue("BIOL 101 Intro Biology");
    expect(screen.getByText("1 of those is now in your completed list.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Past check-ins" })).toBeInTheDocument();
  });
});
