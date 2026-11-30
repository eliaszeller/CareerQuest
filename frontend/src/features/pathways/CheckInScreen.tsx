import { useEffect, useRef, useState } from "react";
import { adviseCourses, COURSE_TEXT_LIMIT, readCourseImage, readCourseText, validateCourseImage } from "./api";
import type { CourseList, Rating } from "./contract";
import { CourseAdviceView } from "./CourseAdviceView";
import { CourseEditor } from "./CourseEditor";
import type { CheckinSession } from "./drafts";
import { useAction, useSlow } from "./hooks";
import { addCourses, clampLoad, cleanCourses, fitCourseText, formatSavedDate, MAX_COURSES, parseCompleted, sinceLastCheckin, toSavedCheckin, VERDICTS } from "./model";
import { ActionButton, PathwayProgress, problemText, RatingBadge } from "./parts";
import { MAX_CHECKINS, previousCheckin, type SavedCheckin } from "./storage";
import "./pathways.css";

export { emptySession, type CheckinSession } from "./drafts";

/** What became of a check-in handed to the plan: kept or not, and any older terms it pushed out. */
export type SaveResult = { saved: boolean; dropped: string[] };

type Props = {
  soc: string;
  title: string;
  trailRating: Rating;
  trailName: string;
  skills: string[];
  history: SavedCheckin[];
  session: CheckinSession;
  onSession: (session: CheckinSession) => void;
  /** Stores the check-in in the plan. `saved` is false when the browser would not keep it. */
  onSaveCheckin: (checkin: SavedCheckin) => SaveResult;
  onBack: () => void;
  onSheet: () => void;
  onRoadmap: () => void;
};

const METHODS: Record<CourseList["method"], string> = {
  pattern: "Read by matching course codes. No language model was used.",
  text_model: "Read by the class language model. Check every row against your original list.",
  vision_model: "Read from your image by the class vision model. Check every row against the picture.",
};

const count = (value: number, noun: string) => `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : "s"}`;

export function CheckInScreen({ soc, title, trailRating, trailName, skills, history, session, onSession, onSaveCheckin, onBack, onSheet, onRoadmap }: Props) {
  const read = useAction();
  const advising = useAction();
  const [readKind, setReadKind] = useState<"text" | "image">("text");
  const [readNote, setReadNote] = useState<{ method: string; notes: string[]; warnings: string[] } | null>(null);
  const [readProblem, setReadProblem] = useState("");
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const latest = useRef(session);
  latest.current = session;
  const imageInput = useRef<HTMLInputElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { if (preview && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(preview.url); }, [preview]);

  const set = (patch: Partial<CheckinSession>) => onSession({ ...latest.current, ...patch });
  const accept = (list: CourseList, emptyMessage: string, notes: string[]) => {
    if (!list.courses.length) {
      setReadProblem(emptyMessage);
      setReadNote(list.warnings.length || notes.length ? { method: "", notes, warnings: list.warnings } : null);
      return;
    }
    const merged = addCourses(latest.current.courses, list.courses);
    set({ courses: merged.courses });
    const outcome = [`Added ${count(merged.added, "course")}.`];
    if (merged.repeated) outcome.push(`${count(merged.repeated, "course")} already on your list: left as you had ${merged.repeated === 1 ? "it" : "them"}.`);
    if (merged.overLimit) outcome.push(`${count(merged.overLimit, "course")} left out: a list holds ${MAX_COURSES}. Remove the ones you won’t take, then read again.`);
    setReadNote({ method: METHODS[list.method], notes: [...outcome, ...notes], warnings: list.warnings });
    window.setTimeout(() => listHeading.current?.focus(), 0);
  };

  const fit = fitCourseText(session.text, COURSE_TEXT_LIMIT);
  const readText = async () => {
    if (!session.text.trim() || read.busy) return;
    setReadKind("text"); setReadProblem(""); setReadNote(null);
    const list = await read.run((signal) => readCourseText(fit.text, signal));
    if (!list) return;
    accept(list, "We couldn’t find any courses in that text. Check that each line has a course name, or add them by hand below.",
      fit.cutCharacters ? [`Only the first part was read. ${count(fit.cutLines, "line")} (${count(fit.cutCharacters, "character")}) were over the ${COURSE_TEXT_LIMIT.toLocaleString("en-US")}-character limit. Delete the lines already read and press “Read my list” again for the rest.`] : []);
  };

  const readImage = async (file: File | undefined) => {
    if (!file || read.busy) return;
    const problem = validateCourseImage(file);
    if (problem) { read.reset(); setReadProblem(problem); setReadNote(null); return; }
    if (typeof URL.createObjectURL === "function") setPreview({ url: URL.createObjectURL(file), name: file.name });
    setReadKind("image"); setReadProblem(""); setReadNote(null);
    const list = await read.run((signal) => readCourseImage(file, signal));
    if (list) accept(list, "We couldn’t read any courses from that image. Paste the list as text instead.", []);
  };

  const courses = cleanCourses(session.courses);
  const canAdvise = courses.length > 0 && session.term.trim().length > 0;
  const advise = async () => {
    if (!canAdvise || advising.busy) return;
    const term = session.term.trim().replace(/\s+/g, " ");
    const load = clampLoad(session.loadCredits);
    setSaved(null);
    const advice = await advising.run((signal) => adviseCourses({ soc, trail_rating: trailRating, term, courses, completed: parseCompleted(session.completed), load_credits: load, skills }, signal));
    if (!advice) return;
    set({ advice, advisedCourses: courses, loadCredits: load });
    setSaved(onSaveCheckin(toSavedCheckin(term, load, courses, advice)));
    window.setTimeout(() => resultHeading.current?.focus(), 0);
  };

  const readingImage = read.busy && readKind === "image";
  const slowImage = useSlow(readingImage);
  let readFailure = readProblem;
  if (!readFailure && read.error) {
    const problem = problemText(read.error, readKind === "image" ? "reading your screenshot" : "reading your list");
    readFailure = readKind === "image" && read.error.kind === "server" ? "We couldn’t read that image. Paste the list as text instead. It’s the more reliable way."
      : `${problem.title} ${problem.detail}${read.error.kind === "cancelled" ? "" : " You can also add your courses by hand below."}`;
  }
  const adviceProblem = advising.error ? problemText(advising.error, "getting advice") : null;
  const previous = previousCheckin(history, session.term);
  const completed = parseCompleted(session.completed);
  const stale = session.advice !== null && JSON.stringify(courses) !== JSON.stringify(session.advisedCourses);
  const past = [...history].reverse();

  return <main id="main" className="paths-page pw-page pw-checkin">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 4 · Semester check-in</p><h1 tabIndex={-1}>What to take next.</h1>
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
            <textarea id="pw-paste" rows={7} value={session.text} aria-describedby="pw-paste-limit" placeholder={"BIOL 201 Human Anatomy 4 credits\nCHEM 110 General Chemistry 4 credits\nENGL 102 College Writing II 3 credits"}
              onChange={(event) => set({ text: event.target.value })} />
            <small id="pw-paste-limit" className={fit.cutCharacters ? "pw-field-problem" : undefined}>{fit.cutCharacters
              ? `That’s ${count(session.text.length, "character")}. We can read ${COURSE_TEXT_LIMIT.toLocaleString("en-US")} at a time, so the last ${count(fit.cutLines, "line")} (${count(fit.cutCharacters, "character")}) won’t be read this time. Nothing is deleted from the box.`
              : `We can read up to ${COURSE_TEXT_LIMIT.toLocaleString("en-US")} characters at a time.${session.text ? ` This is ${session.text.length.toLocaleString("en-US")}.` : ""}`}</small>
            <div className="pw-inline-actions">
              <ActionButton action={{ busy: read.busy && readKind === "text", cancel: read.cancel }} busyLabel="Reading your list…" disabled={!session.text.trim() || read.busy} onClick={() => { void readText(); }}>{read.error && readKind === "text" ? "Try again" : "Read my list"}</ActionButton>
              <small>One course per line works best. You can fix anything afterwards.</small>
            </div>
          </div>
          <div className="pw-block pw-upload">
            <label htmlFor="pw-image">Or upload a screenshot <span className="pw-beta">Beta</span></label>
            <input id="pw-image" ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={read.busy} aria-describedby="pw-image-help"
              onChange={(event) => { void readImage(event.target.files?.[0]); event.target.value = ""; }} />
            <small id="pw-image-help">PNG, JPG or WebP, up to 5 MB. Image reading makes more mistakes than pasting, so check every row.</small>
          </div>
          {readingImage && <div className="pw-inline-actions"><p role="status">Reading your screenshot…</p>{slowImage && <button type="button" className="text-button" onClick={() => { read.cancel(); window.setTimeout(() => imageInput.current?.focus(), 0); }}>Cancel</button>}</div>}
          {readFailure && <p className="pw-error" role="alert">{readFailure}</p>}
        </section>

        <section className="pw-panel" aria-labelledby="pw-list-title">
          <h2 id="pw-list-title" ref={listHeading} tabIndex={-1}>3. Check your list</h2>
          <p>Fix anything we got wrong, and tick the classes your program <strong>requires</strong>. We can’t see your degree plan, so we rely on you for that.</p>
          {readNote && <div className="pw-read-note" role="status">
            {readNote.method && <p>{readNote.method}</p>}
            {readNote.notes.length + readNote.warnings.length > 0 && <ul>{[...readNote.notes, ...readNote.warnings].map((line, index) => <li key={index}>{line}</li>)}</ul>}
          </div>}
          <div className={preview ? "pw-list-with-preview" : ""}>
            <div>
              {!session.courses.length && <p className="pw-state">No courses yet. Paste your list above, or add them one at a time.</p>}
              <CourseEditor courses={session.courses} onChange={(next) => set({ courses: next })} />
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
            <ActionButton action={advising} busyLabel="Weighing your options…" disabled={!canAdvise} onClick={() => { void advise(); }}>{advising.error ? "Try again" : session.advice ? "Get advice again" : "Get advice"}</ActionButton>
            {!courses.length && <small>Add at least one course first.</small>}
            {courses.length > 0 && !session.term.trim() && <small>Name the term first.</small>}
          </div>
          {adviceProblem && <p className="pw-error" role="alert"><strong>{adviceProblem.title}</strong> {advising.error?.kind === "not_found" ? "Go back to the trail map to check your plan. Your list is still here." : `${adviceProblem.detail} Your list is still here.`}</p>}
        </section>

        {session.advice && <section className="pw-panel pw-advice-panel" aria-labelledby="pw-advice-title">
          <h2 id="pw-advice-title" ref={resultHeading} tabIndex={-1}>Advice for {session.term.trim() || "this term"}</h2>
          {stale && <p className="pw-generic" role="status">You’ve changed the list since this advice. Press “Get advice again” to refresh it.</p>}
          {saved && saved.saved && <p className="pw-saved" role="status">Saved to your plan on this device.{saved.dropped.length > 0 && ` We keep your ${MAX_CHECKINS} most recent check-ins, so ${saved.dropped.join(" and ")} ${saved.dropped.length === 1 ? "was" : "were"} removed to make room.`}</p>}
          {saved && !saved.saved && <p className="pw-error" role="status">We couldn’t save this in your browser. Print the advisor sheet to keep a copy.</p>}
          <CourseAdviceView advice={session.advice} courses={session.advisedCourses} term={session.term.trim() || "this term"} loadCredits={clampLoad(session.loadCredits)} />
          <div className="pw-inline-actions">
            <button type="button" className="primary-button" onClick={onSheet}>Make my advisor sheet →</button>
          </div>
        </section>}
      </div>

      <aside className="pw-checkin-side" aria-label="Your check-in history">
        {previous && <section className="pw-panel pw-since">
          <h2>Since your last check-in</h2>
          {sinceLastCheckin(previous, completed).map((line, index) => <p key={index}>{line}</p>)}
          {previous.schedule.length > 0 && <>
            <ul>{previous.schedule.map((item, index) => <li key={index}>{item}</li>)}</ul>
            <button type="button" className="text-button" onClick={() => set({ completed: [...completed, ...previous.schedule.filter((item) => !completed.some((done) => done.toLowerCase() === item.toLowerCase()))].join("\n") })}>I finished these: add to completed</button>
          </>}
        </section>}
        <section className="pw-panel pw-history">
          <h2>Past check-ins</h2>
          {!past.length && <p>None yet. Each check-in is saved in this browser so next semester starts from here.</p>}
          {past.map((item) => <details key={`${item.term}-${item.saved_at}`}>
            <summary><strong>{item.term}</strong> <span>{formatSavedDate(item.saved_at)} · {item.load_credits} credits</span></summary>
            {item.schedule.length > 0 ? <ul>{item.schedule.map((course, index) => <li key={index}>{course}</li>)}</ul> : <p>No schedule was suggested.</p>}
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
