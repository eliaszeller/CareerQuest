import { useCallback, useEffect, useRef, useState } from "react";
import half from "../../assets/john-head-half.png";
import open from "../../assets/john-head-open.png";
import shut from "../../assets/john-head-shut.png";
import "./guide.css";

/** Milliseconds per letter while John is talking. */
const LETTER_MS = 26;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/*
 * John's head, cropped from his original portrait. The half-open and open frames are the same
 * crop with only the mouth repainted, so he looks the same while he talks.
 */
const FRAMES = [shut, half, open] as const;
export type Mouth = 0 | 1 | 2;

/** John's head. `mouth` picks the frame: 0 shut, 1 half open, 2 open. */
export function TalkingHead({ mouth = 0, decorative = false }: { mouth?: Mouth; decorative?: boolean }) {
  return <div className="jb-head" role={decorative ? undefined : "img"} aria-hidden={decorative || undefined}
    aria-label={decorative ? undefined : "John Business, CareerQuest’s pixel-art guide in sunglasses and a suit"}>
    {/* All three frames stay loaded; only the current one shows, so the mouth never flickers. */}
    {FRAMES.map((src, frame) => <img key={frame} src={src} alt="" draggable={false} className={frame === mouth ? "on" : undefined} />)}
    <span className="jb-glint" aria-hidden="true" />
  </div>;
}

/**
 * John's mouth as he says the letter just typed: open on vowels, half open on consonants,
 * shut on spaces and punctuation and before he starts.
 */
export function mouthAfter(line: string, shown: number): Mouth {
  if (shown <= 0 || shown > line.length) return 0;
  const said = line[shown - 1];
  if (!/[\p{L}\p{N}]/u.test(said)) return 0;
  return /[aeiouyáéíóú]/i.test(said) ? 2 : 1;
}

type Props = {
  /** What John says, one box at a time. */
  lines: string[];
  /** Called when the reader moves past the last line. Without it the last line stays up. */
  onDone?: () => void;
  /** Called when the reader hides John. Shows the hide button when given. */
  onHide?: () => void;
  floating?: boolean;
  /** What a screen reader calls the box. John's usual box names itself. */
  label?: string;
  /** One more button beside "Next", such as "Another tip". */
  more?: { label: string; onClick: () => void };
};

/**
 * A retro dialogue box: John's head on the left, his words typed out one letter at a time.
 * Clicking the box, or Enter or Space on its button, finishes the line, then moves to the next.
 * Screen readers get each whole line at once.
 */
export function DialogueBox({ lines, onDone, onHide, floating = false, label = "John Business, your guide", more }: Props) {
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
    // Past the last line: close, or, where John stays on the page, start his lines again.
    if (onDone) onDone();
    else restart();
  }, [typing, last, line.length, onDone]);

  function restart() {
    setIndex(0);
    setShown(prefersReducedMotion() ? Number.MAX_SAFE_INTEGER : 0);
  }

  const nextLabel = typing ? "Skip" : !last ? "Next" : onDone ? "Got it" : lines.length > 1 ? "Talk again" : null;

  return <section className={floating ? "jb-box floating" : "jb-box"} aria-label={label}>
    <div className="jb-frame" onClick={(event) => { if ((event.target as HTMLElement).closest("button, a")) return; advance(); }}>
      <TalkingHead mouth={typing ? mouthAfter(line, shown) : 0} decorative={floating} />
      <div className="jb-words">
        <p className="jb-line" aria-hidden="true"><span className="jb-star">*</span>{line.slice(0, shown)}<span className="jb-rest">{line.slice(shown)}</span></p>
        <p className="visually-hidden" aria-live="polite">{line}</p>
        <div className="jb-controls">
          {lines.length > 1 && <span className="jb-count">{index + 1}/{lines.length}</span>}
          {nextLabel && <button type="button" className="jb-next" onClick={advance}>
            {nextLabel}{!typing && <span className="jb-caret" aria-hidden="true">▼</span>}
          </button>}
          {more && <button type="button" className="jb-next" onClick={more.onClick}>{more.label}</button>}
          {onHide && <button type="button" className="jb-hide" onClick={onHide}>Hide John</button>}
        </div>
      </div>
    </div>
  </section>;
}
