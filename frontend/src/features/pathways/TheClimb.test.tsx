import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { LifeStage } from "./contract";
import { toggleMilestone } from "./model";
import type { SavedCheckin } from "./storage";
import { blueTrail, greenTrail } from "./testData";
import { TheClimb } from "./TheClimb";

const fall: SavedCheckin = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy", "ENGL 102 College Writing II"] };

type HarnessProps = { start?: string[]; lifeStage?: LifeStage; onCheckIn?: () => void; onResume?: () => void; onSwitchTrail?: (id: string) => void };
function Harness({ start = [], lifeStage = "college", onCheckIn = vi.fn(), onResume, onSwitchTrail }: HarnessProps) {
  const [done, setDone] = useState<string[]>(start);
  const [skipped, setSkipped] = useState<string[]>([]);
  return <TheClimb trail={blueTrail} career="Registered Nurses" done={done} checkins={[fall]} credits={32} lifeStage={lifeStage} onCheckIn={onCheckIn} onResume={onResume}
    onToggle={(id) => { setDone(toggleMilestone(done, id)); setSkipped(skipped.filter((item) => item !== id)); }}
    skipped={skipped} onSkip={(id) => { setSkipped(toggleMilestone(skipped, id)); setDone(done.filter((item) => item !== id)); }}
    trails={[blueTrail, greenTrail]} study="public_in_state" onSwitchTrail={onSwitchTrail} />;
}

describe("The climb", () => {
  it("draws every camp, step and check-in as a named button, and names the trail in words", () => {
    render(<Harness />);
    const climb = screen.getByRole("region", { name: "The climb" });
    // It opens on where the student is; the whole route is one button away.
    expect(within(within(climb).getByRole("list", { name: /trail to Registered Nurses/ })).getAllByRole("button").length).toBeLessThan(12);
    fireEvent.click(within(climb).getByRole("button", { name: "See the whole mountain" }));
    expect(within(climb).getByRole("button", { name: "Back to where I am" })).toHaveAttribute("aria-pressed", "true");
    expect(within(climb).getByText("Blue")).toBeInTheDocument();
    expect(within(climb).getByText("Four-year nursing degree")).toBeInTheDocument();
    expect(within(climb).getByText(/0 of 6 steps done · 26% of credits/)).toBeInTheDocument();
    const markers = within(within(climb).getByRole("list", { name: /trail to Registered Nurses/ })).getAllByRole("button");
    expect(markers).toHaveLength(12);
    expect(markers.map((marker) => marker.getAttribute("aria-label")).slice(0, 3)).toEqual([
      "Past check-in: Fall 2026 check-in, done",
      "Step, Classes: Finish anatomy and physiology, next",
      "Step, Try it first: Shadow or volunteer where nurses work, later",
    ]);
    expect(within(climb).getByRole("button", { name: "Next checkpoint: New term? Add this term’s classes" })).toBeInTheDocument();
    expect(within(climb).getByText("About 4 years to the summit")).toBeInTheDocument();
    // The next step is picked to begin with.
    expect(within(climb).getByRole("heading", { name: "Finish anatomy and physiology" })).toBeInTheDocument();
  });

  it("shows a marker's detail when it is clicked or focused, and ticks a step from the panel", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "See the whole mountain" }));
    fireEvent.click(screen.getByRole("button", { name: /^Camp, School:/ }));
    expect(screen.getByRole("heading", { name: "Bachelor of Science in Nursing" })).toBeInTheDocument();
    expect(screen.getByText("About 4 years")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.focus(screen.getByRole("button", { name: /^Past check-in:/ }));
    expect(screen.getByText("BIOL 201 Human Anatomy · ENGL 102 College Writing II")).toBeInTheDocument();

    const step = screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, next" });
    fireEvent.click(step);
    expect(step).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("checkbox", { name: "Done: Finish anatomy and physiology" }));
    // The flag fills, the climber's next step moves on, and the panel stays on the step just ticked.
    expect(screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, done" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("checkbox", { name: "Done: Finish anatomy and physiology" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Step, Try it first: Shadow or volunteer where nurses work, next" })).toBeInTheDocument();
    expect(screen.getByText(/1 of 6 steps done/)).toBeInTheDocument();
  });

  it("starts a check-in from the next checkpoint", () => {
    const onCheckIn = vi.fn();
    render(<Harness onCheckIn={onCheckIn} />);
    fireEvent.click(screen.getByRole("button", { name: "Next checkpoint: New term? Add this term’s classes" }));
    fireEvent.click(screen.getByRole("button", { name: /Go to the check-in/ }));
    expect(onCheckIn).toHaveBeenCalled();
  });

  it("has Sherpa John give one tip for the next step, another on request, and a way to the résumé", () => {
    const onResume = vi.fn();
    // The next step is "Shadow or volunteer": an experience step, whose first tip is about the résumé.
    render(<Harness start={["class-prereqs"]} lifeStage="workforce" onResume={onResume} />);
    expect(screen.getByText(/Tips are general guidance written by the CareerQuest team/)).toBeInTheDocument();
    const john = screen.getByRole("button", { name: "Sherpa John: get a tip" });
    expect(john).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(john);
    expect(john).toHaveAttribute("aria-expanded", "true");
    const tip = screen.getByRole("region", { name: "Sherpa John’s tip" });
    expect(within(tip).getByText(/Update your résumé after each new role or project/)).toBeInTheDocument();
    fireEvent.click(within(tip).getByRole("button", { name: "Update my résumé" }));
    expect(onResume).toHaveBeenCalled();
    fireEvent.click(within(tip).getByRole("button", { name: "Another tip" }));
    expect(within(tip).queryByText(/Update your résumé after each new role or project/)).not.toBeInTheDocument();
    expect(within(tip).getByText(/^2\//)).toBeInTheDocument();
    fireEvent.click(within(tip).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Sherpa John’s tip" })).not.toBeInTheDocument();
  });

  it("lets a step be marked as not applying, which moves the climber on and can be undone", () => {
    render(<Harness />);
    const skip = () => screen.getByRole("checkbox", { name: "Doesn’t apply to me: Finish anatomy and physiology" });
    fireEvent.click(skip());
    expect(skip()).toBeChecked();
    expect(screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, doesn’t apply to me" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step, Try it first: Shadow or volunteer where nurses work, next" })).toBeInTheDocument();
    expect(screen.getByText(/0 of 6 steps done · 1 not for me/)).toBeInTheDocument();
    // Done replaces it; unticking Done leaves the step open again.
    fireEvent.click(screen.getByRole("checkbox", { name: "Done: Finish anatomy and physiology" }));
    expect(skip()).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Done: Finish anatomy and physiology" }));
    expect(screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, next" })).toBeInTheDocument();
  });

  it("shows the other trails as forks on the whole mountain only, with a comparison and a way to switch", () => {
    const onSwitchTrail = vi.fn();
    render(<Harness onSwitchTrail={onSwitchTrail} />);
    expect(screen.queryByRole("button", { name: /^Another trail:/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See the whole mountain" }));
    fireEvent.click(screen.getByRole("button", { name: "Another trail: Green circle, Associate degree first" }));
    expect(screen.getByText("About 1.5 years sooner, with about $22,300 less in tuition, compared with your trail.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to this trail" }));
    expect(onSwitchTrail).toHaveBeenCalledWith("green");
    // Back to the focused view, where forks are not drawn.
    expect(screen.queryByRole("button", { name: /^Another trail:/ })).not.toBeInTheDocument();
  });
});
