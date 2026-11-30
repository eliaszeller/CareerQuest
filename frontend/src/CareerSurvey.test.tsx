import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { predictCareer, questions } from "./careerPredictor";

const baseline = () => Object.fromEntries(questions.map(({ id }) => [id, 0]));

describe("career questionnaire", () => {
  it("completes from onboarding, preserves answers during review, and resets on retake", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /start your quest/i }));
    fireEvent.click(screen.getByRole("button", { name: /take the career questionnaire/i }));

    expect(screen.getByRole("button", { name: "Next question" })).toBeDisabled();
    const finish = () => questions.forEach(({ id, options }, index) => {
      const choice = id === "Trades" ? options.length - 1 : 0;
      fireEvent.click(screen.getByRole("radio", { name: options[choice], exact: true }));
      fireEvent.click(screen.getByRole("button", { name: index === questions.length - 1 ? "See my matches" : "Next question" }));
    });

    finish();

    expect(screen.getByRole("heading", { name: "Your career matches" })).toHaveFocus();
    const matches = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(matches).toHaveLength(7);
    expect(matches[0]).toHaveTextContent("Trades");

    expect(screen.getAllByRole("button", { name: /start a quest in/i })).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Start a quest in Law" }));
    expect(screen.getByRole("heading", { name: "Choose your quest." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paralegal" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /back to career matches/i }));
    expect(screen.getByRole("heading", { name: "Your career matches" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Start a quest in Trades" }));
    fireEvent.click(screen.getByRole("button", { name: "HVAC Technician" }));
    fireEvent.click(screen.getByRole("button", { name: /generate my 3 paths/i }));
    expect(screen.getByRole("heading", { name: "Three ways up." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue to simulation/i }));
    expect(screen.getByRole("heading", { name: "Test your route." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View roadmap →" }));
    expect(screen.getByRole("heading", { name: "Your next 90 days." })).toBeInTheDocument();
    expect(screen.getByText("HVAC Technician", { selector: ".roadmap-summary strong" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /back to simulation/i }));
    fireEvent.click(screen.getByRole("button", { name: /back to paths/i }));
    fireEvent.click(screen.getByRole("button", { name: /refine my quest/i }));
    fireEvent.click(screen.getByRole("button", { name: /back to career matches/i }));
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.getByRole("radio", { name: "Strongly disagree" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    fireEvent.click(screen.getByRole("button", { name: /previous question/i }));
    expect(screen.getByRole("radio", { name: "Strongly disagree" })).toBeChecked();
    finish();
    fireEvent.click(screen.getByRole("button", { name: "Retake questionnaire" }));
    expect(screen.getByRole("button", { name: "Next question" })).toBeDisabled();
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  });

  it("rejects invalid answers and handles balanced and clear personality preferences", () => {
    const answers = baseline();
    expect(questions).toHaveLength(30);
    expect(predictCareer({ ...answers, workplace: -1 })).toBeNull();
    expect(predictCareer({})).toBeNull();
    expect(predictCareer(answers)).toMatchObject({ type: null, preferences: "××××" });
    expect(predictCareer({
      ...answers, energy: 1, decision: 1, examples: 1, deadline: 1,
    })).toMatchObject({ type: "Defender (ISFJ)", groups: ["Sentinels"] });
  });

  it.each(["Healthcare", "Business", "Education", "Military", "Law", "Trades", "Political"])(
    "can rank %s first when it is the strongest interest",
    (category) => {
      expect(predictCareer({ ...baseline(), [category]: 4 })?.matches[0].name).toBe(category);
    },
  );
});
