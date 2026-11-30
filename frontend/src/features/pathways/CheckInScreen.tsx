import { useEffect, useRef, useState } from "react";
import { adviseCourses, PathwaysUnavailable, readCourseImage, readCourseText, validateCourseImage } from "./api";
import type { Course, CourseAdvice, CourseList, Rating } from "./contract";
import { CourseAdviceView } from "./CourseAdviceView";
import { CourseEditor } from "./CourseEditor";
import { clampLoad, cleanCourses, formatSavedDate, mergeCourses, parseCompleted, sinceLastCheckin, suggestTerm, toSavedCheckin, VERDICTS } from "./model";
import { PathwayProgress, RatingBadge } from "./parts";
import { previousCheckin, type SavedCheckin } from "./storage";
import "./pathways.css";

/** The working state of one check-in. Held by the app so the advisor sheet can print it. */
export type CheckinSession = {
  term: string;
  text: string;
  courses: Course[];
  completed: string;
  loadCredits: number;
  advice: CourseAdvice | null;
  /** The list exactly as it was sent for advice, so verdicts keep their course names. */
  advisedCourses: Course[];
};

export function emptySession(now: Date = new Date()): CheckinSession {
  return { term: suggestTerm(now), text: "", courses: [], completed: "", loadCredits: 15, advice: null, advisedCourses: [] };
}

type Props = {
  soc: string;
  title: string;
  trailRating: Rating;
  trailName: string;
  skills: string[];
  history: SavedCheckin[];
  session: CheckinSession;
  onSession: (session: CheckinSession) => void;
  /** Stores the check-in in the plan. Returns false when the browser would not save it. */
  onSaveCheckin: (checkin: SavedCheckin) => boolean;
  onBack: () => void;
  onSheet: () => void;
  onRoadmap: () => void;
};

const METHODS: Record<CourseList["method"], string> = {
  pattern: "Read by matching course codes. No language model was used.",
  text_model: "Read by the class language model. Check every row against your original list.",
  vision_model: "Read from your image by the class vision model. Check every row against the picture.",
};

export function CheckInScreen({ soc, title, trailRating, trailName, skills, history, session, onSession, onSaveCheckin, onBack, onSheet, onRoadmap }: Props) {
  const [reading, setReading] = useState<"text" | "image" | null>(null);
  const [readNote, setReadNote] = useState<{ method: string; warnings: string[] } | null>(null);
  const [readError, setReadError] = useState("");
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [advising, setAdvising] = useState(false);
  const [adviceError, setAdviceError] = useState("");
  const [saved, setSaved] = useState<boolean | null>(null);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef(session);
  latest.current = session;
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => () => { if (preview && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(preview.url); }, [preview]);

  const set = (patch: Partial<CheckinSession>) => onSession({ ...latest.current, ...patch });
  const begin = () => { controller.current?.abort(); const next = new AbortController(); controller.current = next; return next; };
  const accept = (list: CourseList, emptyMessage: string) => {
    if (!list.courses.length) { setReadError(emptyMessage); setReadNote(list.warnings.length ? { method: "", warnings: list.warnings } : null); return; }
    set({ courses: mergeCourses(latest.current.courses, list.courses) });
    setReadNote({ method: METHODS[list.method], warnings: list.warnings });
  };

  const readText = async () => {
    if (!session.text.trim() || reading) return;
    const request = begin();
    setReading("text"); setReadError(""); setReadNote(null);
    try {
      const list = await readCourseText(session.text, request.signal);
      if (!request.signal.aborted) accept(list, "We couldn’t find any courses in that text. Check that each line has a course name, or add them by hand below.");
    } catch (error) {
      if (!request.signal.aborted) setReadError(error instanceof PathwaysUnavailable ? "We couldn’t reach CareerQuest’s server. Start the backend, or add your courses by hand below." : "We couldn’t read that list. Try again, or add your courses by hand below.");
    } finally { if (!request.signal.aborted) setReading(null); }
  };

  const readImage = async (file: File | undefined) => {
    if (!file || reading) return;
    const problem = validateCourseImage(file);
    if (problem) { setReadError(problem); return; }
    const request = begin();
    if (typeof URL.createObjectURL === "function") setPreview({ url: URL.createObjectURL(file), name: file.name });
    setReading("image"); setReadError(""); setReadNote(null);
    try {
      const list = await readCourseImage(file, request.signal);
      if (!request.signal.aborted) accept(list, "We couldn’t read any courses from that image. Paste the list as text instead.");
    } catch {
      if (!request.signal.aborted) setReadError("We couldn’t read that image. Paste the list as text instead. It’s the more reliable way.");
    } finally { if (!request.signal.aborted) setReading(null); }
  };

  const courses = cleanCourses(session.courses);
  const canAdvise = courses.length > 0 && session.term.trim().length > 0 && !advising;
  const advise = async () => {
    if (!canAdvise) return;
    const request = begin();
    const term = session.term.trim();
    const load = clampLoad(session.loadCredits);
    setAdvising(true); setAdviceError(""); setSaved(null);
    try {
      const advice = await adviseCourses({ soc, trail_rating: trailRating, term, courses, completed: parseCompleted(session.completed), load_credits: load, skills }, request.signal);
      if (request.signal.aborted) return;
      set({ advice, advisedCourses: courses, loadCredits: load });
      setSaved(onSaveCheckin(toSavedCheckin(term, load, courses, advice)));
      window.setTimeout(() => resultHeading.current?.focus(), 0);
    } catch (error) {
      if (!request.signal.aborted) setAdviceError(error instanceof PathwaysUnavailable ? "We couldn’t reach CareerQuest’s server. Your list is still here. Start the backend and try again." : "We couldn’t get advice for this list. Your list is still here. Try again in a moment.");
    } finally { if (!request.signal.aborted) setAdvising(false); }
  };

  const previous = previousCheckin(history, session.term);
  const completed = parseCompleted(session.completed);
  const stale = session.advice !== null && JSON.stringify(courses) !== JSON.stringify(session.advisedCourses);
  const past = [...history].reverse();

  return <main id="main" className="paths-page pw-page pw-checkin">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 4 · Semester check-in</p><h1>What to take next.</h1>
        <p>Bring the classes on offer this term. We’ll say which ones build toward <strong>{title}</strong> on the <RatingBadge rating={trailRating} compact /> trail ({trailName}).</p></div>
      <PathwayProgress current="checkin" />
    </div>

    <div className="pw-checkin-layout">
      <div className="pw-checkin-main">
        <section className="pw-panel" aria-labelledby="pw-term-title">
          <h2 id="pw-term-title">1. This term</h2>
          <div className="pw-term-row">
            <div className="pw-block"><label htmlFor="pw-term">Term</label>
              <input id="pw-term" value={session.term} maxLength={40} placeholder="e.g. Spring 2027" onChange={(event) => set({ term: event.target.value })} /></div>
            <div className="pw-block"><label htmlFor="pw-load">Usual load, in credits</label>
              <input id="pw-load" type="number" min={3} max={24} step={1} inputMode="numeric" value={session.loadCredits} aria-describedby="pw-load-help"
                onChange={(event) => set({ loadCredits: event.target.value === "" ? 0 : Number(event.target.value) })} onBlur={() => set({ loadCredits: clampLoad(session.loadCredits) })} />
              <small id="pw-load-help">Between 3 and 24. Full time is usually 12 to 15.</small></div>
          </div>
        </section>

        <section className="pw-panel" aria-labelledby="pw-bring-title">
          <h2 id="pw-bring-title">2. Bring your classes</h2>
          <p className="pw-privacy">Your course list, and any screenshot you upload, may be sent to the class model server to be read. Leave out anything you don’t want to share.</p>
          <div className="pw-block">
            <label htmlFor="pw-paste">Paste the classes you can choose from</label>
            <textarea id="pw-paste" rows={7} value={session.text} maxLength={20000} placeholder={"BIOL 201 Human Anatomy 4 credits\nCHEM 110 General Chemistry 4 credits\nENGL 102 College Writing II 3 credits"}
              onChange={(event) => set({ text: event.target.value })} />
            <div className="pw-inline-actions">
              <button type="button" className="primary-button" disabled={!session.text.trim() || reading !== null} onClick={() => { void readText(); }}>{reading === "text" ? "Reading your list…" : "Read my list"}</button>
              <small>One course per line works best. You can fix anything afterwards.</small>
            </div>
          </div>
          <div className="pw-block pw-upload">
            <label htmlFor="pw-image">Or upload a screenshot <span className="pw-beta">Beta</span></label>
            <input id="pw-image" type="file" accept="image/png,image/jpeg,image/webp" disabled={reading !== null} aria-describedby="pw-image-help"
              onChange={(event) => { void readImage(event.target.files?.[0]); event.target.value = ""; }} />
            <small id="pw-image-help">PNG, JPG or WebP, up to 5 MB. Image reading makes more mistakes than pasting, so check every row.</small>
          </div>
          {reading === "image" && <p role="status">Reading your screenshot…</p>}
          {readError && <p className="pw-error" role="alert">{readError}</p>}
        </section>

        <section className="pw-panel" aria-labelledby="pw-list-title">
          <h2 id="pw-list-title">3. Check your list</h2>
          <p>Fix anything we got wrong, and tick the classes your program <strong>requires</strong>. We can’t see your degree plan, so we rely on you for that.</p>
          {readNote && <div className="pw-read-note" role="status">
            {readNote.method && <p>{readNote.method}</p>}
            {readNote.warnings.length > 0 && <ul>{readNote.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          </div>}
          <div className={preview ? "pw-list-with-preview" : ""}>
            <div>
              {!session.courses.length && <p className="pw-state">No courses yet. Paste your list above, or add them one at a time.</p>}
              <CourseEditor courses={session.courses} onChange={(next) => set({ courses: next })} disabled={advising} />
            </div>
            {preview && <figure className="pw-preview">
              <img src={preview.url} alt={`Your uploaded screenshot, ${preview.name}`} />
              <figcaption>Your screenshot, to check against. <button type="button" className="pw-link" onClick={() => setPreview(null)}>Hide</button></figcaption>
            </figure>}
          </div>
        </section>

        <section className="pw-panel" aria-labelledby="pw-done-title">
          <h2 id="pw-done-title">4. What you’ve already finished</h2>
          <div className="pw-block">
            <label htmlFor="pw-completed">Completed courses <span>Optional · one per line</span></label>
            <textarea id="pw-completed" rows={4} value={session.completed} maxLength={8000} placeholder={"BIOL 101 Intro Biology\nENGL 101 College Writing I"} onChange={(event) => set({ completed: event.target.value })} />
          </div>
          <div className="pw-inline-actions">
            <button type="button" className="primary-button" disabled={!canAdvise} onClick={() => { void advise(); }}>{advising ? "Weighing your options…" : session.advice ? "Get advice again" : "Get advice"}</button>
            {!courses.length && <small>Add at least one course first.</small>}
            {courses.length > 0 && !session.term.trim() && <small>Name the term first.</small>}
          </div>
          {adviceError && <p className="pw-error" role="alert">{adviceError}</p>}
        </section>

        {session.advice && <section className="pw-panel pw-advice-panel" aria-labelledby="pw-advice-title">
          <h2 id="pw-advice-title" ref={resultHeading} tabIndex={-1}>Advice for {session.term.trim() || "this term"}</h2>
          {stale && <p className="pw-generic" role="status">You’ve changed the list since this advice. Press “Get advice again” to refresh it.</p>}
          {saved !== null && <p className="pw-saved" role="status">{saved ? "Saved to your plan on this device." : "We couldn’t save this in your browser. Print the advisor sheet to keep a copy."}</p>}
          <CourseAdviceView advice={session.advice} courses={session.advisedCourses} term={session.term.trim() || "this term"} loadCredits={clampLoad(session.loadCredits)} />
          <div className="pw-inline-actions">
            <button type="button" className="primary-button" onClick={onSheet}>Make my advisor sheet →</button>
          </div>
        </section>}
      </div>

      <aside className="pw-checkin-side" aria-label="Your check-in history">
        {previous && <section className="pw-panel pw-since">
          <h2>Since your last check-in</h2>
          {sinceLastCheckin(previous, completed).map((line) => <p key={line}>{line}</p>)}
          {previous.schedule.length > 0 && <>
            <ul>{previous.schedule.map((item) => <li key={item}>{item}</li>)}</ul>
            <button type="button" className="text-button" onClick={() => set({ completed: [...completed, ...previous.schedule.filter((item) => !completed.some((done) => done.toLowerCase() === item.toLowerCase()))].join("\n") })}>I finished these: add to completed</button>
          </>}
        </section>}
        <section className="pw-panel pw-history">
          <h2>Past check-ins</h2>
          {!past.length && <p>None yet. Each check-in is saved in this browser so next semester starts from here.</p>}
          {past.map((item) => <details key={`${item.term}-${item.saved_at}`}>
            <summary><strong>{item.term}</strong> <span>{formatSavedDate(item.saved_at)} · {item.load_credits} credits</span></summary>
            {item.schedule.length > 0 ? <ul>{item.schedule.map((course) => <li key={course}>{course}</li>)}</ul> : <p>No schedule was suggested.</p>}
            {item.picks.length > 0 && <p className="pw-note">{item.picks.map((pick) => `${pick.title}: ${VERDICTS[pick.verdict].label}`).join(" · ")}</p>}
          </details>)}
        </section>
      </aside>
    </div>

    <div className="quest-footer pw-footer">
      <button className="text-button" type="button" onClick={onBack}>← Back to trail map</button>
      <div>
        <button className="text-button" type="button" onClick={onSheet}>Advisor sheet</button>
        <button className="primary-button" type="button" onClick={onRoadmap}>Continue to my roadmap →</button>
      </div>
    </div>
  </main>;
}
