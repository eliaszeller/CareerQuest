import { useCallback, useEffect, useRef, useState } from "react";
import "./guide.css";

/** Milliseconds per letter while John is talking. */
const LETTER_MS = 26;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/*
 * John's head, front on, as colour pixel art: slicked gold hair, black sunglasses, a salesman's
 * smile, white collar, tie and dark suit. Each letter is one pixel of the colour in PALETTE.
 * Rows 14 and 15 are the mouth, swapped in as John speaks.
 */
const PALETTE: Record<string, string> = {
  H: "#f1c24a", h: "#b9831f", S: "#f3c393", s: "#cf9467", K: "#15131c", W: "#ffffff",
  M: "#4a1820", T: "#fff4e0", C: "#2c2238", c: "#17121f", N: "#5b2c47",
};
const FACE = [
  "........HHHHHHHH........",
  "......HHHHHHHHHHHH......",
  ".....HHHHHHHHHHHHHH.....",
  "....HHHHhHHHHHHhHHHH....",
  "....HHHhHHHHHHHHhHHH....",
  "....HHHHHHHHHHHHHHHH....",
  "....HHSSSSSSSSSSSSHH....",
  "....HSSSSSSSSSSSSSSH....",
  "....SKKKKKKSSKKKKKKS....",
  "...sSKKKKKKKKKKKKKKSs...",
  "...sSSKKKKSSSSKKKKSSs...",
  "....SSSSSSSSSSSSSSSS....",
  "....SSSSSSSssSSSSSSS....",
  "....SSSSSSSSSSSSSSSS....",
  "", "",
  ".....SSSSSSSSSSSSSS.....",
  "......sSSSSSSSSSSs......",
  "........ssssssss........",
  "......CCCWWWWWWCCC......",
  "....CCCCCWWNNWWCCCCC....",
  "...CCCCCCcWNNWcCCCCCC...",
  "..CCCCCCCcWNNWcCCCCCCC..",
  "..CCCCCCCCcNNcCCCCCCCC..",
];
const MOUTH_SHUT = ["....SSSSMSSSSSSMSSSS....", "....SSSSSMMMMMMSSSSS...."];
const MOUTH_OPEN = ["....SSSSMMMMMMMMSSSS....", "....SSSSSMTTTTMSSSSS...."];

/** One SVG path per colour: a 1x1 square for every pixel of it. */
function paint(mouth: string[]): [string, string][] {
  const rows = FACE.map((row, y) => (y === 14 ? mouth[0] : y === 15 ? mouth[1] : row));
  const paths: Record<string, string> = {};
  rows.forEach((row, y) => [...row].forEach((cell, x) => { if (PALETTE[cell]) paths[cell] = (paths[cell] ?? "") + `M${x} ${y}h1v1h-1z`; }));
  return Object.entries(paths).map(([cell, d]) => [PALETTE[cell], d]);
}
const SHUT = paint(MOUTH_SHUT);
const OPEN = paint(MOUTH_OPEN);

/** John's head, looking straight at you. `open` shows his mouth open on the letter he is saying. */
export function TalkingHead({ open = false, decorative = false }: { open?: boolean; decorative?: boolean }) {
  return <div className="jb-head">
    <svg viewBox="0 0 24 24" shapeRendering="crispEdges" role={decorative ? undefined : "img"} aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : "John Business, CareerQuest’s pixel-art guide in sunglasses and a suit"}>
      {(open ? OPEN : SHUT).map(([fill, d]) => <path key={fill} fill={fill} d={d} />)}
      <rect className="jb-glint" x="6" y="8" width="1" height="1" fill="#ffffff" />
    </svg>
  </div>;
}

/** Whether John's mouth is open as he says the letter just typed: open on letters, shut on spaces and punctuation. */
export function mouthOpenAfter(line: string, shown: number): boolean {
  if (shown <= 0 || shown > line.length) return false;
  const said = line[shown - 1];
  if (!/[\p{L}\p{N}]/u.test(said)) return false;
  // Vowels always open; consonants alternate, so the mouth moves about once a syllable.
  return /[aeiouyáéíóú]/i.test(said) || shown % 2 === 0;
}

type Props = {
  /** What John says, one box at a time. */
  lines: string[];
  /** Called when the reader moves past the last line. Without it the last line stays up. */
  onDone?: () => void;
  /** Called when the reader hides John. Shows the hide button when given. */
  onHide?: () => void;
  floating?: boolean;
};

/**
 * A retro dialogue box: John's head on the left, his words typed out one letter at a time.
 * Clicking the box, or Enter or Space on its button, finishes the line, then moves to the next.
 * Screen readers get each whole line at once.
 */
export function DialogueBox({ lines, onDone, onHide, floating = false }: Props) {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? Number.MAX_SAFE_INTEGER : 0));
  const line = lines[Math.min(index, lines.length - 1)] ?? "";
  const typing = shown < line.length;
  const last = index >= lines.length - 1;
  const key = lines.join("\n");
  const first = useRef(true);

  // A new script starts at its first line.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setIndex(0);
    setShown(prefersReducedMotion() ? Number.MAX_SAFE_INTEGER : 0);
  }, [key]);

  useEffect(() => {
    if (!typing) return;
    // A beat after punctuation, so John's mouth shuts between phrases.
    const pause = shown > 0 && /[.,!?;:…]/.test(line[shown - 1]) ? LETTER_MS * 7 : line[shown] === " " ? LETTER_MS / 2 : LETTER_MS;
    const timer = window.setTimeout(() => setShown((count) => count + 1), pause);
    return () => window.clearTimeout(timer);
  }, [typing, shown, line]);

  const advance = useCallback(() => {
    if (typing) { setShown(line.length); return; }
    if (!last) {
      setIndex((current) => current + 1);
      setShown(prefersReducedMotion() ? Number.MAX_SAFE_INTEGER : 0);
      return;
    }
    onDone?.();
  }, [typing, last, line.length, onDone]);

  const nextLabel = typing ? "Skip" : last ? (onDone ? "Got it" : null) : "Next";

  return <section className={floating ? "jb-box floating" : "jb-box"} aria-label="John Business, your guide">
    <div className="jb-frame" onClick={(event) => { if ((event.target as HTMLElement).closest("button, a")) return; advance(); }}>
      <TalkingHead open={typing && mouthOpenAfter(line, shown)} decorative={floating} />
      <div className="jb-words">
        <p className="jb-line" aria-hidden="true"><span className="jb-star">*</span>{line.slice(0, shown)}<span className="jb-rest">{line.slice(shown)}</span></p>
        <p className="visually-hidden" aria-live="polite">{line}</p>
        <div className="jb-controls">
          {lines.length > 1 && <span className="jb-count">{index + 1}/{lines.length}</span>}
          {nextLabel && <button type="button" className="jb-next" onClick={advance}>
            {nextLabel}{!typing && <span className="jb-caret" aria-hidden="true">▼</span>}
          </button>}
          {onHide && <button type="button" className="jb-hide" onClick={onHide}>Hide John</button>}
        </div>
      </div>
    </div>
  </section>;
}
