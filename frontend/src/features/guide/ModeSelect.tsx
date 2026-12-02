import { useRef, useState, type KeyboardEvent } from "react";

/** Pixel icons: each letter is one pixel of that colour, "." is empty. */
const ICON_COLORS: Record<string, string> = { W: "#fff8e4", B: "#76c9f2", G: "#4f9b6e", R: "#e0533f", Y: "#ffe066", K: "#12182a", S: "#8a97b5" };
const MOUNTAIN = [
  "........R.......",
  "........RR......",
  "........RRR.....",
  "........K.......",
  ".......WWW......",
  "......WWWWW.....",
  ".....WWSWWWW....",
  "....SSSSSWWWS...",
  "...SSSSSSSSSSS..",
  "..SSSSGSSSSSSSS.",
  ".SSSGGGGSSSGSSSS",
  "SSSGGGGGGSGGGSSS",
  "GGGGGGGGGGGGGGGG",
];
const COMPASS = [
  ".....WWWWWW.....",
  "...WWKKKKKKWW...",
  "..WKKKKRRKKKKW..",
  ".WKKKKKRRKKKKKW.",
  ".WKKKKRRRRKKKKW.",
  "WKKKKKRRRRKKKKKW",
  "WKKKKKKYYKKKKKKW",
  "WKKKKKKYYKKKKKKW",
  "WKKKKKSSSSKKKKKW",
  ".WKKKKSSSSKKKKW.",
  ".WKKKKKSSKKKKKW.",
  "..WKKKKSSKKKKW..",
  "...WWKKKKKKWW...",
  ".....WWWWWW.....",
];

function PixelIcon({ rows }: { rows: string[] }) {
  const paths: Record<string, string> = {};
  rows.forEach((row, y) => [...row].forEach((cell, x) => { if (ICON_COLORS[cell]) paths[cell] = (paths[cell] ?? "") + `M${x} ${y}h1v1h-1z`; }));
  return <svg className="ms-icon" viewBox={`-1 -1 18 ${rows.length + 2}`} shapeRendering="crispEdges" aria-hidden="true">
    {Object.entries(paths).map(([cell, d]) => <path key={cell} fill={ICON_COLORS[cell]} d={d} />)}
  </svg>;
}

export type Mode = { id: string; title: string; who: string; detail: string; time: string; icon: "mountain" | "compass"; onStart: () => void };

/**
 * The two ways in, laid out like a game's mode-select screen. Arrow keys move between modes,
 * hovering or focusing one highlights it, and Enter or a click starts it.
 */
export function ModeSelect({ modes }: { modes: Mode[] }) {
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + modes.length) % modes.length;
    setActive(next);
    buttons.current[next]?.focus();
  };
  return <section className="ms-screen" aria-labelledby="ms-title">
    <div className="ms-header">
      <h2 id="ms-title">Choose how to start</h2>
      <p>Pick one. You can switch any time.</p>
    </div>
    <div className="ms-modes" role="group" aria-labelledby="ms-title">
      {modes.map((mode, index) => (
        <button key={mode.id} ref={(node) => { buttons.current[index] = node; }} type="button"
          className={index === active ? "ms-mode is-active" : "ms-mode"} tabIndex={index === active ? 0 : -1}
          onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onKeyDown={(event) => move(event, index)} onClick={mode.onStart}>
          <span className="ms-cursor" aria-hidden="true">▶</span>
          <PixelIcon rows={mode.icon === "mountain" ? MOUNTAIN : COMPASS} />
          <span className="ms-title">{mode.title}</span>
          <span className="ms-who">{mode.who}</span>
          <span className="ms-detail">{mode.detail}</span>
          <span className="ms-time">{mode.time}</span>
        </button>
      ))}
    </div>
    <p className="ms-hint" aria-hidden="true">← → to choose · Enter to start</p>
  </section>;
}
