import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { tipsFor } from "./climb";
import type { LifeStage } from "./contract";
import { toggleMilestone } from "./model";
import type { SavedCheckin } from "./storage";
import { blueTrail } from "./testData";
import { TheClimb } from "./TheClimb";

const fall: SavedCheckin = { term: "Fall 2026", saved_at: "2026-09-02T12:00:00.000Z", load_credits: 15, picks: [], schedule: ["BIOL 201 Human Anatomy", "ENGL 102 College Writing II"] };

type HarnessProps = { start?: string[]; lifeStage?: LifeStage; onCheckIn?: () => void };
function Harness({ start = [], lifeStage = "college", onCheckIn = vi.fn() }: HarnessProps) {
  const [done, setDone] = useState<string[]>(start);
  const [skipped, setSkipped] = useState<string[]>([]);
  return <TheClimb trail={blueTrail} career="Registered Nurses" done={done} checkins={[fall]} credits={32} lifeStage={lifeStage} onCheckIn={onCheckIn}
    onToggle={(id) => { setDone(toggleMilestone(done, id)); setSkipped(skipped.filter((item) => item !== id)); }}
    skipped={skipped} onSkip={(id) => { setSkipped(toggleMilestone(skipped, id)); setDone(done.filter((item) => item !== id)); }} />;
}
const trailList = (): HTMLElement => screen.getByRole("list", { name: /trail to Registered Nurses/ });
const wholeMountain = (): void => { fireEvent.click(screen.getByRole("button", { name: "See the whole mountain" })); };

describe("The climb", () => {
  it("opens on the student's own switchback, with one card for what is next", () => {
    render(<Harness />);
    const climb = screen.getByRole("region", { name: "The climb" });
    expect(within(climb).getByText("Blue")).toBeInTheDocument();
    expect(within(climb).getByText("Four-year nursing degree")).toBeInTheDocument();
    expect(within(climb).getByText(/0 of 6 steps done · 26% of credits/)).toBeInTheDocument();
    // The idle view holds only what is near the climber: fewer markers than the whole mountain.
    const near = within(trailList()).getAllByRole("button").length;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(12);
    const card = within(climb).getByRole("group", { name: "Next up" });
    expect(within(card).getByRole("heading", { name: "Next up: Finish anatomy and physiology" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Done: Finish anatomy and physiology" })).toHaveTextContent("Done");
    expect(within(card).getByRole("button", { name: "Doesn’t apply to me: Finish anatomy and physiology" })).toBeInTheDocument();
    expect(within(climb).getByRole("button", { name: "Ask Sherpa John for a tip" })).toBeInTheDocument();
  });

  it("zooms out to every camp, step and check-in as a named button, with the career on the summit banner, and back", () => {
    render(<Harness />);
    const climb = screen.getByRole("region", { name: "The climb" });
    wholeMountain();
    expect(within(climb).getByRole("button", { name: "Back to my spot" })).toHaveAttribute("aria-pressed", "true");
    const markers = within(trailList()).getAllByRole("button");
    expect(markers).toHaveLength(12);
    expect(markers.map((marker) => marker.getAttribute("aria-label")).slice(0, 3)).toEqual([
      "Past check-in: Fall 2026 check-in, done",
      "Step, Classes: Finish anatomy and physiology, next",
      "Step, Try it first: Shadow or volunteer where nurses work, later",
    ]);
    expect(within(climb).getByRole("button", { name: "Next checkpoint: New term? Add this term’s classes" })).toBeInTheDocument();
    expect(within(climb).getByText("Registered Nurses")).toBeInTheDocument();
    expect(within(climb).getByText("About 4 years to the summit")).toBeInTheDocument();
    // The other trails are not drawn here any more: switching trails is on the trail map.
    expect(within(climb).queryByRole("button", { name: /Another trail|Switch to this trail/ })).not.toBeInTheDocument();
    fireEvent.click(within(climb).getByRole("button", { name: "Back to my spot" }));
    expect(within(climb).getByRole("button", { name: "See the whole mountain" })).toHaveAttribute("aria-pressed", "false");
    expect(within(climb).queryByText("About 4 years to the summit")).not.toBeInTheDocument();
  });

  it("marks the next step done from the card and moves on to the one after", () => {
    render(<Harness />);
    wholeMountain();
    fireEvent.click(screen.getByRole("button", { name: "Done: Finish anatomy and physiology" }));
    expect(screen.getByRole("heading", { name: "Next up: Shadow or volunteer where nurses work" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step, Try it first: Shadow or volunteer where nurses work, next" })).toBeInTheDocument();
    expect(screen.getByText(/1 of 6 steps done/)).toBeInTheDocument();
    // The mountain keeps every marker it had.
    expect(within(trailList()).getAllByRole("button")).toHaveLength(12);
  });

  it("shows a marker in the card when it is clicked, and lets a done step be undone there", () => {
    render(<Harness start={["class-prereqs"]} />);
    wholeMountain();
    fireEvent.click(screen.getByRole("button", { name: /^Camp, School:/ }));
    const picked = screen.getByRole("group", { name: "The marker you picked" });
    expect(within(picked).getByRole("heading", { name: "Bachelor of Science in Nursing" })).toBeInTheDocument();
    expect(within(picked).getByText("About 4 years")).toBeInTheDocument();
    expect(within(picked).queryByRole("button", { name: /^Done:/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Past check-in:/ }));
    expect(screen.getByText("BIOL 201 Human Anatomy · ENGL 102 College Writing II")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to what’s next" }));
    expect(screen.getByRole("group", { name: "Next up" })).toBeInTheDocument();

    const step = screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, done" });
    fireEvent.click(step);
    expect(step).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Not done yet: Finish anatomy and physiology" }));
    expect(screen.getByRole("heading", { name: "Next up: Finish anatomy and physiology" })).toBeInTheDocument();
    expect(screen.getByText(/0 of 6 steps done/)).toBeInTheDocument();
  });

  it("starts a check-in from the next check-in's flag", () => {
    const onCheckIn = vi.fn();
    render(<Harness onCheckIn={onCheckIn} />);
    wholeMountain();
    fireEvent.click(screen.getByRole("button", { name: "Next checkpoint: New term? Add this term’s classes" }));
    expect(screen.getByRole("heading", { name: "New term? Add this term’s classes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Go to the check-in/ }));
    expect(onCheckIn).toHaveBeenCalledOnce();
  });

  it("has Sherpa John give one tip for the next step in John's dialogue box, and another on request", () => {
    render(<Harness />);
    const tips = tipsFor("class", "college");
    expect(screen.queryByRole("region", { name: "Sherpa John’s tip" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ask Sherpa John for a tip" }));
    const box = screen.getByRole("region", { name: "Sherpa John’s tip" });
    expect(within(box).getByText(tips[0].text, { selector: "[aria-live]" })).toBeInTheDocument();
    expect(screen.getByText(/general guidance written by the CareerQuest team/)).toBeInTheDocument();
    fireEvent.click(within(box).getByRole("button", { name: "Another tip" }));
    expect(within(box).getByText(tips[1].text, { selector: "[aria-live]" })).toBeInTheDocument();
    // Tips are words only: no résumé button, and nothing else to press but the box's own controls.
    expect(screen.queryByRole("button", { name: /résumé|resume/i })).not.toBeInTheDocument();
    fireEvent.click(within(box).getByRole("button", { name: "Skip" }));
    fireEvent.click(within(box).getByRole("button", { name: /Got it/ }));
    expect(screen.queryByRole("region", { name: "Sherpa John’s tip" })).not.toBeInTheDocument();
  });

  it("lets a step be marked as not applying, which can be undone from its flag", () => {
    render(<Harness />);
    wholeMountain();
    fireEvent.click(screen.getByRole("button", { name: "Doesn’t apply to me: Finish anatomy and physiology" }));
    // It is passed, not done: the next step moves on and the count keeps it apart.
    const skippedFlag = screen.getByRole("button", { name: "Step, Classes: Finish anatomy and physiology, doesn’t apply to me" });
    expect(screen.getByRole("heading", { name: "Next up: Shadow or volunteer where nurses work" })).toBeInTheDocument();
    expect(screen.getByText(/0 of 6 steps done · 1 not for me/)).toBeInTheDocument();
    fireEvent.click(skippedFlag);
    fireEvent.click(screen.getByRole("button", { name: "It does apply to me: Finish anatomy and physiology" }));
    expect(screen.getByRole("heading", { name: "Next up: Finish anatomy and physiology" })).toBeInTheDocument();
    expect(screen.queryByText(/not for me/)).not.toBeInTheDocument();
  });

  it("leaves out “Doesn’t apply to me” when there is no way to record it", () => {
    render(<TheClimb trail={blueTrail} career="Registered Nurses" done={[]} checkins={[]} credits={null} lifeStage={null} onCheckIn={vi.fn()} onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Done: Finish anatomy and physiology" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Doesn’t apply to me/ })).not.toBeInTheDocument();
  });
});
