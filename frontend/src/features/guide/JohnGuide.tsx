import { useEffect, useState } from "react";
import type { RoutePath } from "../../router";
import { DialogueBox, TalkingHead } from "./DialogueBox";

export type GuideContext = { name: string; destination: string | null };

/** What John says when the student reaches each screen. Screens with John already on them have none. */
export function guideLines(path: RoutePath, { name, destination }: GuideContext): string[] | null {
  const hello = name ? `, ${name}` : "";
  switch (path) {
    case "/start": return [
      "Welcome aboard. I’m John Business, and I’ll be with you on every step of this trail.",
      "Three quick questions and you’re in: what to call you, where you are in school or work, and what you’re into.",
      "There are no wrong answers. You can change any of it later.",
    ];
    case "/build": case "/resume": return [
      `This is your character sheet${hello}. Every skill you add helps me rank careers that fit you.`,
      "Anything pulled from a resume is only a suggestion. Nothing counts until you approve it.",
    ];
    case "/character": return [
      `Looking sharp${hello}. You’re all set.`,
      "That summary is what I’ll use to rank careers for you. Check it over, then continue when you’re ready.",
    ];
    case "/destination": return [
      "Stage 1: choose your destination. That’s the job you’re aiming for.",
      "Search a job title, browse a field, or let your answers rank careers for you. Each card shows pay, schooling and outlook from public data.",
      "Pick the one that catches your eye. You can always come back and swap.",
    ];
    case "/trails": return [
      destination ? `Stage 2: the trail map to ${destination}.` : "Stage 2: the trail map.",
      "Green, blue and black trails are different routes up the same mountain. The color tells you the pace and the competition, not which is better.",
      "Compare the years and the price, then choose the trail that fits your life.",
    ];
    case "/checkin": return [
      "Stage 3: the semester check-in.",
      "Paste the classes on offer this term and tick the ones your program requires.",
      "I’ll show you which ones build toward your job, and what to ask your school advisor.",
    ];
    case "/plan": return [
      `Stage 4: your plan${hello}. This is what you came for.`,
      "The climb shows where you stand on your trail and what’s next. Find me on the mountain for a tip.",
      "Under it: three things to do before your next check-in, every milestone, and who to ask.",
      "Come back each term and we’ll check in again.",
    ];
    case "/sources": return [
      "Every number in CareerQuest has a source. This page lists them.",
    ];
    default: return null;
  }
}

const SEEN_KEY = "careerquest.guide.seen";
const HIDDEN_KEY = "careerquest.guide.hidden";

function readSeen(): string[] {
  try { return JSON.parse(window.sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]; } catch { return []; }
}
/** "Hide John" lasts for this browser session only. An older version kept it for good: that flag is dropped. */
function readHidden(): boolean {
  try {
    window.localStorage.removeItem(HIDDEN_KEY);
    return window.sessionStorage.getItem(HIDDEN_KEY) === "1";
  } catch { return false; }
}
function writeHidden(hidden: boolean): void {
  try { if (hidden) window.sessionStorage.setItem(HIDDEN_KEY, "1"); else window.sessionStorage.removeItem(HIDDEN_KEY); } catch { /* a browser that won't keep it shows John again */ }
}

/**
 * John in the corner of every screen after the home page. He speaks the first time the student
 * reaches a screen; after that he waits behind a "Talk to John" button. Going back to the home
 * page starts a new run-through, so he speaks on every screen again.
 */
export function JohnGuide({ path, context }: { path: RoutePath; context: GuideContext }) {
  const lines = guideLines(path, context);
  const [hidden, setHidden] = useState(readHidden);
  const [open, setOpen] = useState(false);

  // Reaching a screen: John speaks if he hasn't on this screen yet, unless the student hid him.
  useEffect(() => {
    if (path === "/") { try { window.sessionStorage.removeItem(SEEN_KEY); } catch { /* nothing to forget */ } }
    setOpen(!hidden && !readSeen().includes(path));
  }, [path]); // hidden is read only on arrival: hiding and calling John set `open` themselves

  // Sherpa John, on the climb, speaks in the same place: the everyday John gives way to him.
  useEffect(() => {
    const quiet = (): void => setOpen(false);
    window.addEventListener("careerquest:sherpa", quiet);
    return () => window.removeEventListener("careerquest:sherpa", quiet);
  }, []);

  // While John is docked, the page can scroll past him, and Escape sends him to his corner.
  const docked = Boolean(lines) && open;
  useEffect(() => {
    if (!docked) return;
    document.body.classList.add("jb-docked");
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") done(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.classList.remove("jb-docked"); window.removeEventListener("keydown", onKey); };
  });

  if (!lines) return null;
  function done() {
    const seen = readSeen();
    if (!seen.includes(path)) window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen, path]));
    setOpen(false);
  }
  const hide = () => { writeHidden(true); setHidden(true); done(); };
  const talk = () => { writeHidden(false); setHidden(false); setOpen(true); };

  if (open) return <div className="jb-dock"><DialogueBox floating lines={lines} onDone={done} onHide={hide} /></div>;
  return <button type="button" className="jb-summon" onClick={talk}>
    <TalkingHead decorative /><span>Talk to John</span>
  </button>;
}
