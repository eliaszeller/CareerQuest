import { useCallback, useEffect, useRef, useState } from "react";
import "./guide.css";

/** Milliseconds per letter while John is talking. */
const LETTER_MS = 26;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/*
 * John's head as one-bit pixel art, drawn for the dialogue box: slicked-back hair, sunglasses
 * and a salesman's smirk. "#" is a lit pixel. The mouth rows swap while he talks.
 */
const HEAD = [
  "......########......",
  "....############....",
  "...##############...",
  "..###.#.#.#.#######.",
  "..##############.##.",
  "..##............##..",
  "..#..............#..",
  ".##################.",
  ".########..######.#.",
  "..#.####....####.#..",
  "..#..............#..",
  "..#.......#......#..",
  "MOUTH",
  "MOUTH2",
  "...#....####....#...",
  "....#..........#....",
  ".....##########.....",
  "........#..#........",
  "...#####.##.#####...",
  "..######.##.######..",
];
const MOUTH_SHUT = ["..#..........##..#..", "..#....######....#.."];
const MOUTH_OPEN = ["..#.....####.....#..", "..#....#....#....#.."];

function pixels(rows: string[]): string {
  return rows.flatMap((row, y) => [...row].map((cell, x) => (cell === "#" ? `M${x} ${y}h1v1h-1z` : ""))).join("");
}
const headRows = (mouth: string[]) => HEAD.map((row) => (row === "MOUTH" ? mouth[0] : row === "MOUTH2" ? mouth[1] : row));
const SHUT = pixels(headRows(MOUTH_SHUT));
const OPEN = pixels(headRows(MOUTH_OPEN));

/** John's pixel head, with a mouth that opens and shuts while he talks. */
export function TalkingHead({ talking, decorative = false }: { talking: boolean; decorative?: boolean }) {
  return <div className={talking ? "jb-head talking" : "jb-head"}>
    <svg viewBox="-1 -1 22 22" shapeRendering="crispEdges" role={decorative ? undefined : "img"} aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : "John Business, CareerQuest’s guide, in pixel art with slicked hair and sunglasses"}>
      <path className="jb-shut" d={SHUT} />
      <path className="jb-open" d={OPEN} />
      <rect className="jb-glint" x="4" y="7" width="1" height="1" />
    </svg>
  </div>;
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
    const timer = window.setTimeout(() => setShown((count) => count + 1), line[shown] === " " ? LETTER_MS / 2 : LETTER_MS);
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
      <TalkingHead talking={typing} decorative={floating} />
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
