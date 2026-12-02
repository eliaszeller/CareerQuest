import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { TalkingHead } from "./DialogueBox";
import "./raceline.css";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How long John takes to run across the line before the screen moves on. */
const CROSS_MS = 1100;

type Recap = { label: string; value: string };

type Props = {
  kind: "start" | "finish";
  /** The career the plan heads for. */
  career: string;
  /** The trail's name, such as "Community college, then a BSN". */
  trail: string;
  /** Start: what crossing does ("into your first check-in"). Finish: the numbers to look back on. */
  recap?: Recap[];
  /** Start: carry on into the plan. Finish: back to My plan. */
  onCross: () => void;
  onHome: () => void;
  /** Leave without crossing: back where the student was. */
  onClose: () => void;
  /** Finish only: print the plan. */
  onPrint?: () => void;
};

/** 24 pixel confetti bits: where each one flies and its colour. */
const CONFETTI = Array.from({ length: 24 }, (_, index) => ({
  x: Math.round(Math.cos((index / 24) * Math.PI * 2) * (60 + (index % 3) * 34)),
  y: Math.round(Math.sin((index / 24) * Math.PI * 2) * (44 + (index % 4) * 18)) - 30,
  color: ["#ffe066", "#e0533f", "#76c9f2", "#dbe97a", "#fff8e4"][index % 5],
}));

/**
 * A start line or a finish line to cross: a pixel race track with John at the start, a
 * checkered line, and one button that sends him over it. The start line opens a new plan; the
 * finish line closes one, with a short recap. Both have a way home.
 */
export function RaceLine({ kind, career, trail, recap = [], onCross, onHome, onClose, onPrint }: Props) {
  const [crossed, setCrossed] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const crossButton = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | null>(null);
  const start = kind === "start";
  const headingId = `rl-${kind}-title`;

  // Focus the line when the screen opens, and hand focus back when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    crossButton.current?.focus({ preventScroll: true });
    document.body.classList.add("rl-open");
    return () => {
      document.body.classList.remove("rl-open");
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, []);

  // After the finish line, focus moves to the recap's heading.
  useEffect(() => {
    if (crossed && !start) document.getElementById(`${headingId}-done`)?.focus({ preventScroll: true });
  }, [crossed, start, headingId]);

  const cross = () => {
    if (crossed) return;
    setCrossed(true);
    if (start) timer.current = window.setTimeout(onCross, prefersReducedMotion() ? 0 : CROSS_MS);
  };

  // Escape leaves; Tab stays inside the screen.
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); if (start || !crossed) onClose(); else onCross(); return; }
    if (event.key !== "Tab" || !dialog.current) return;
    const items = [...dialog.current.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='0']")];
    if (items.length === 0) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  return <div className="rl-layer" onKeyDown={keys}>
    <div ref={dialog} className={`rl-screen rl-${kind}${crossed ? " is-crossed" : ""}`} role="dialog" aria-modal="true" aria-labelledby={headingId}>
      <div className="rl-top">
        <p className="rl-kicker">{start ? "New plan" : "Trail complete"}</p>
        <button type="button" className="rl-home" onClick={onHome}><span aria-hidden="true">⌂</span> Home</button>
      </div>
      <h2 id={headingId} className="rl-title">{start ? "On your marks." : "The finish line."}</h2>
      <p className="rl-sub"><strong>{career}</strong>, by the {trail} trail.</p>

      {/* The track: John, the line, and a burst of confetti once he's over it. */}
      <div className="rl-track" aria-hidden="true">
        <span className="rl-lane" />
        <span className="rl-banner">{start ? "START" : "FINISH"}</span>
        <span className="rl-line" onClick={cross} />
        {!start && <span className="rl-tape"><i /><i /></span>}
        <span className="rl-runner"><TalkingHead decorative /></span>
        <span className="rl-burst">{CONFETTI.map((bit, index) => <i key={index} style={{ "--x": `${bit.x}px`, "--y": `${bit.y}px`, background: bit.color } as CSSProperties} />)}</span>
      </div>

      <p className="rl-john" aria-live="polite">
        {start
          ? crossed ? "* And you’re off. Your first check-in is next." : "* Every route starts with one step over the line. Ready when you are."
          : crossed ? "* You did it. Every step on this trail, ticked." : "* That was the last step. Cross the line and take a bow."}
      </p>

      {crossed && !start ? <div className="rl-recap">
        <h3 id={`${headingId}-done`} tabIndex={-1}>You crossed the finish line</h3>
        {recap.length > 0 && <dl>{recap.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
        <div className="rl-actions">
          <button type="button" className="rl-button" onClick={onHome}>Back to home</button>
          <button type="button" className="rl-button rl-quiet" onClick={onCross}>Back to my plan</button>
          {onPrint && <button type="button" className="rl-button rl-quiet" onClick={onPrint}>Print my plan</button>}
        </div>
      </div> : <div className="rl-actions">
        <button ref={crossButton} type="button" className="rl-button rl-cross" onClick={cross} disabled={crossed}>
          {start ? "Cross the start line" : "Cross the finish line"} <span aria-hidden="true">▶</span>
        </button>
        <button type="button" className="rl-button rl-quiet" onClick={onClose} disabled={crossed}>{start ? "Not yet" : "Later"}</button>
      </div>}
    </div>
  </div>;
}
