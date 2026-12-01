import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import catalog from "./catalog.json";
import type { SurveyResult } from "./contract";
import { Survey, SurveyState } from "./Survey";

const ids = catalog.questions.map(q => q.id);
const LAST = catalog.sections.length - 1;

afterEach(() => vi.unstubAllGlobals());
it("keeps a completed draft available after the API fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const state: SurveyState = { answers: Object.fromEntries(ids.map(id => [id, null])), step: LAST, result: null };
  const onChange = vi.fn();
  render(<Survey state={state} onChange={onChange} onExit={vi.fn()} onChoose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /See my directions/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your answers are still here");
  await waitFor(() => expect(screen.getByRole("button", { name: /See my directions/ })).toBeEnabled());
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getAllByRole("radio", { name: "Not sure yet" }).every(input => (input as HTMLInputElement).checked)).toBe(true);
});

it("asks the work-style questions as either/or choices", () => {
  const step = catalog.sections.findIndex(section => section.id === "workstyle");
  const { container } = render(<Survey state={{ answers: {}, step, result: null }} onChange={vi.fn()} onExit={vi.fn()} onChoose={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "How you like to work" })).toBeInTheDocument();
  expect(container.querySelectorAll("fieldset.survey-question")).toHaveLength(4);
  expect(screen.getByRole("radio", { name: "Time on my own" })).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Strongly agree" })).toBeNull();
  expect(screen.getAllByRole("radio", { name: "Not sure yet" })).toHaveLength(4);
});

it("shows example jobs that open a search, and the work style in the person's own words", () => {
  const result: SurveyResult = {
    version: "careerquest-survey-1.2", answered_count: 38, not_sure_count: 0, has_direction: true, note: "",
    careers: catalog.careers.map(career => ({ category: career.id as SurveyResult["careers"][number]["category"], score: 50, answered_items: 3, reasons: [] })),
    learning: [], location: [],
    work_style: [{ question_id: "q35", text: "After a demanding day, what usually helps you recharge?", response: 2 }],
  };
  const onChoose = vi.fn();
  render(<Survey state={{ answers: {}, step: 0, result }} onChange={vi.fn()} onExit={vi.fn()} onChoose={onChoose} />);
  expect(screen.getByText("Time on my own")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Search careers for Registered Nurse" }));
  expect(onChoose).toHaveBeenCalledWith("Healthcare", "Registered Nurse");
  fireEvent.click(screen.getByRole("button", { name: "Explore Healthcare →" }));
  expect(onChoose).toHaveBeenLastCalledWith("Healthcare");
});
