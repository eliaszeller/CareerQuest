import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RaceLine } from "./RaceLine";

describe("RaceLine", () => {
  it("crosses the start line, then moves on", () => {
    vi.useFakeTimers();
    const onCross = vi.fn();
    render(<RaceLine kind="start" career="Registered Nurses" trail="Blue" onCross={onCross} onHome={vi.fn()} onClose={vi.fn()} />);
    const cross = screen.getByRole("button", { name: /cross the start line/i });
    expect(cross).toHaveFocus();
    fireEvent.click(cross);
    expect(onCross).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1200); });
    expect(onCross).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("goes home from the start line, and Escape leaves it", () => {
    const onHome = vi.fn(), onClose = vi.fn();
    render(<RaceLine kind="start" career="Registered Nurses" trail="Blue" onCross={vi.fn()} onHome={onHome} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: /home/i }));
    expect(onHome).toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a recap past the finish line, with a way home", () => {
    const onHome = vi.fn(), onCross = vi.fn();
    render(<RaceLine kind="finish" career="Registered Nurses" trail="Blue" recap={[{ label: "Steps done", value: "12 of 12" }]}
      onCross={onCross} onHome={onHome} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /cross the finish line/i }));
    expect(screen.getByRole("heading", { name: "You crossed the finish line" })).toHaveFocus();
    expect(screen.getByText("12 of 12")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to home" }));
    expect(onHome).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back to my plan" }));
    expect(onCross).toHaveBeenCalled();
  });
});
