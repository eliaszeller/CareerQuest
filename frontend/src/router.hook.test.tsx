import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useHashRoute } from "./router";

afterEach(() => { vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

function Probe() {
  const { path, lost, navigate } = useHashRoute();
  return <>
    <p data-testid="where">{path}{lost ? " (lost)" : ""}</p>
    <button type="button" onClick={() => navigate("/trails")}>Go to trails</button>
    <button type="button" onClick={() => navigate("/sources", { replace: true })}>Swap to sources</button>
    <a href="#spot">Jump</a>
    <h2 id="spot">Spot</h2>
  </>;
}
const where = () => screen.getByTestId("where").textContent;
/** What the browser does on Back, Forward or a typed hash: the URL changes, then the events fire. */
function browserMovesTo(hash: string) {
  window.history.replaceState(null, "", hash);
  fireEvent(window, new PopStateEvent("popstate"));
  fireEvent(window, new HashChangeEvent("hashchange"));
}

describe("useHashRoute", () => {
  it("starts on the screen named in the address bar", () => {
    window.history.replaceState(null, "", "#/checkin");
    render(<Probe />);
    expect(where()).toBe("/checkin");
  });

  it("starts on the landing page when there is no hash", () => {
    render(<Probe />);
    expect(where()).toBe("/");
  });

  it("adds a history entry when it navigates, and none when it replaces", () => {
    render(<Probe />);
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    fireEvent.click(screen.getByRole("button", { name: "Go to trails" }));
    expect(where()).toBe("/trails");
    expect(window.location.hash).toBe("#/trails");
    expect(push).toHaveBeenCalledTimes(1);
    // Already there: nothing new is added.
    fireEvent.click(screen.getByRole("button", { name: "Go to trails" }));
    expect(push).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Swap to sources" }));
    expect(where()).toBe("/sources");
    expect(window.location.hash).toBe("#/sources");
    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("follows Back, Forward and a typed address", () => {
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "Go to trails" }));
    browserMovesTo("#/roadmap");
    expect(where()).toBe("/roadmap");
    browserMovesTo("/");
    expect(where()).toBe("/");
  });

  it("reports an address that is not a screen", () => {
    render(<Probe />);
    browserMovesTo("#/no-such-screen");
    expect(where()).toBe("/ (lost)");
    fireEvent.click(screen.getByRole("button", { name: "Go to trails" }));
    expect(where()).toBe("/trails");
  });

  it("keeps the screen and its address when an in-page link is used", () => {
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "Go to trails" }));
    fireEvent.click(screen.getByRole("link", { name: "Jump" }));
    expect(where()).toBe("/trails");
    expect(window.location.hash).toBe("#/trails");
    expect(screen.getByRole("heading", { name: "Spot" })).toHaveFocus();
    browserMovesTo("#spot");
    expect(where()).toBe("/trails");
    expect(window.location.hash).toBe("#/trails");
  });
});
