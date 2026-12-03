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

it("recommends three fields, keeps the rest back, and narrows them down to careers to compare", async () => {
  const fields = catalog.careers.map(career => career.id as SurveyResult["careers"][number]["category"]);
  const result: SurveyResult = {
    version: "careerquest-survey-1.2", answered_count: 38, not_sure_count: 0, has_direction: true, note: "",
    careers: fields.map((category, index) => ({ category, score: 90 - index, answered_items: 3, reasons: index === 0 ? ["You like helping people directly."] : [] })),
    learning: [], location: [], work_style: [],
  };
  const card = (soc: string, title: string) => ({ soc, title, summary: "", education: { level: "bachelors", label: "Bachelor’s degree", source: "bls" }, pay: null, outlook: null, fit: { score: 1, reasons: [] }, salary_check: null, over_limit: false });
  const source = { name: "BLS", version: "2024", license: "Public domain", license_url: "", attribution: "" };
  const fetchMock = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
    const field = (JSON.parse(String(init?.body)) as { field: string }).field;
    return new Response(JSON.stringify({ results: [card(`${field}-1`, `${field} job one`), card(`${field}-2`, `${field} job two`)], generic: false, note: "", source }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  const onNarrow = vi.fn();
  const { container } = render(<Survey state={{ answers: {}, step: 0, result }} onChange={vi.fn()} onExit={vi.fn()} onChoose={vi.fn()} profile={{ profile_text: "biology", skills: ["Listening"] }} onNarrow={onNarrow} />);

  expect(screen.getByRole("heading", { name: "Your top three fields" })).toBeInTheDocument();
  expect(container.querySelectorAll(".survey-top > li")).toHaveLength(3);
  expect(screen.getByText(/Because you agreed: “You like helping people directly\.”/)).toBeInTheDocument();
  const others = screen.getByText(`See the other fields (${fields.length - 3})`).closest("details")!;
  expect(others.open).toBe(false);
  expect(others.querySelectorAll(".survey-career")).toHaveLength(fields.length - 3);

  // Nothing is fetched until the student asks to narrow it down.
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Show me example careers" }));
  const second = await screen.findByRole("button", { name: new RegExp(`${fields[1]} job one`) });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ field: fields[0], limit: 3, profile_text: "biology", skills: ["Listening"], survey_scores: { [fields[0]]: 90 } });
  expect(screen.getByRole("button", { name: "Pick at least one" })).toBeDisabled();
  fireEvent.click(second);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`${fields[1]} job two`) }));
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`${fields[0]} job one`) }));
  expect(second).toHaveAttribute("aria-pressed", "true");
  // Three is the most that can be compared: the rest switch off.
  expect(screen.getByRole("button", { name: new RegExp(`${fields[2]} job one`) })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: `Compare my picks in ${fields[1]} →` }));
  expect(onNarrow).toHaveBeenCalledWith(fields[1], [`${fields[1]}-1`, `${fields[1]}-2`, `${fields[0]}-1`]);
});

it("says it can’t tell yet when the answers show no clear direction, and recommends nothing", () => {
  const result: SurveyResult = {
    version: "careerquest-survey-1.2", answered_count: 10, not_sure_count: 28, has_direction: false, note: "",
    careers: catalog.careers.map(career => ({ category: career.id as SurveyResult["careers"][number]["category"], score: null, answered_items: 0, reasons: [] })),
    learning: [], location: [], work_style: [],
  };
  const { container } = render(<Survey state={{ answers: {}, step: 0, result }} onChange={vi.fn()} onExit={vi.fn()} onChoose={vi.fn()} onNarrow={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Keep exploring: no clear direction yet" })).toBeInTheDocument();
  expect(container.querySelector(".survey-top")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Narrow it down" })).not.toBeInTheDocument();
  expect(container.querySelectorAll(".survey-career")).toHaveLength(catalog.careers.length);
  expect((container.querySelector(".survey-others") as HTMLDetailsElement).open).toBe(true);
});
