import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Milestone } from "./contract";
import { StepCards } from "./StepCards";

const steps: Milestone[] = [
  { id: "experience-shadow", label: "Shadow a nurse for a day", timing: "This term", kind: "experience", detail: "Ask a hospital volunteer office." },
  { id: "money-fafsa", label: "File the FAFSA", timing: "By October", kind: "money", detail: null },
];

describe("John Business cards", () => {
  it("deals steps face down and turns one over to show it", () => {
    const toggle = vi.fn();
    render(<StepCards idPrefix="t" milestones={steps} done={[]} onToggle={toggle} carried={["money-fafsa"]} route={["class-prereqs", "experience-shadow", "money-fafsa", "application-program"]} />);
    const back = screen.getByRole("button", { name: "Turn over Step 2 of 4: Try it first" });
    expect(back).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Turn over Step 3 of 4: Money, from last time" })).toBeInTheDocument();
    fireEvent.click(back);
    expect(back).toHaveAttribute("aria-expanded", "true");
    expect(back.closest("li")).toHaveClass("face-up");
    fireEvent.click(screen.getByRole("checkbox", { name: "Shadow a nurse for a day" }));
    expect(toggle).toHaveBeenCalledWith("experience-shadow");
  });
});
