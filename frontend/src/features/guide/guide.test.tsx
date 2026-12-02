import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogueBox, mouthAfter } from "./DialogueBox";
import { guideLines, JohnGuide } from "./JohnGuide";

afterEach(() => vi.useRealTimers());

describe("John's dialogue box", () => {
  it("types each line out, skips to the end on request, then moves on", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    render(<DialogueBox lines={["Hello there.", "Second line."]} onDone={done} />);
    // Screen readers get the whole line at once.
    expect(screen.getByText("Hello there.", { selector: "[aria-live]" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText("Second line.", { selector: "[aria-live]" })).toBeInTheDocument();
    for (let tick = 0; tick < 40; tick += 1) act(() => { vi.advanceTimersByTime(50); });
    fireEvent.click(screen.getByRole("button", { name: /Got it/ }));
    expect(done).toHaveBeenCalledOnce();
  });
});

describe("John on the page", () => {
  it("can be heard again after his last line", () => {
    render(<DialogueBox lines={["One.", "Two."]} />);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(screen.getByRole("button", { name: /Talk again/ }));
    expect(screen.getByText("One.", { selector: "[aria-live]" })).toBeInTheDocument();
  });
});

describe("John's mouth", () => {
  it("opens on vowels, half opens on consonants and shuts on spaces, punctuation and before he starts", () => {
    const line = "Hi, go.";
    expect(mouthAfter(line, 0)).toBe(0);
    expect(mouthAfter(line, 1)).toBe(1); // "H"
    expect(mouthAfter(line, 2)).toBe(2); // "i"
    expect(mouthAfter(line, 3)).toBe(0); // ","
    expect(mouthAfter(line, 4)).toBe(0); // " "
    expect(mouthAfter(line, 6)).toBe(2); // "o"
    expect(mouthAfter(line, 7)).toBe(0); // "."
  });
});

describe("John on each screen", () => {
  it("names the stage and the destination", () => {
    expect(guideLines("/trails", { name: "", destination: "Registered Nurses" })?.[0]).toBe("Stage 2: the trail map to Registered Nurses.");
    expect(guideLines("/", { name: "", destination: null })).toBeNull();
  });

  it("speaks once per screen, then waits behind Talk to John", () => {
    const { unmount } = render(<JohnGuide path="/start" context={{ name: "", destination: null }} />);
    expect(screen.getByRole("region", { name: "John Business, your guide" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide John" }));
    expect(screen.getByRole("button", { name: "Talk to John" })).toBeInTheDocument();
    unmount();
    render(<JohnGuide path="/start" context={{ name: "", destination: null }} />);
    expect(screen.queryByRole("region", { name: "John Business, your guide" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Talk to John" }));
    expect(screen.getByRole("region", { name: "John Business, your guide" })).toBeInTheDocument();
  });
});
