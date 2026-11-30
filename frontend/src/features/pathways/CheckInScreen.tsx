import { useEffect, useRef, useState } from "react";
import { adviseCourses, COURSE_TEXT_LIMIT, readCourseImage, readCourseText, validateCourseImage } from "./api";
import type { CourseAdviceRequest, CourseList, LifeStage, LoadUnit, Trail } from "./contract";
import { CourseAdviceView } from "./CourseAdviceView";
import { CourseEditor } from "./CourseEditor";
import type { CheckinSession } from "./drafts";
import { useAction, useSlow } from "./hooks";
import { MilestoneList } from "./MilestoneList";
import {
  addCourses, clampCredits, clampLoad, cleanCourses, courseName, creditProgress, creditsFromYears, fitCourseText, formatLoad, formatSavedDate, LOAD_LIMITS,
  loadUnitFor, MAX_COURSES, milestoneCheckin, milestonesDone, nextMilestones, parseCompleted, progressSentences, sinceLastCheckin, toSavedCheckin, VERDICTS,
} from "./model";
import { ActionButton, Fold, PathwayProgress, problemText, RatingBadge } from "./parts";
import { MAX_CHECKINS, previousCheckin, type SavedCheckin } from "./storage";
import { StageList } from "./TrailCard";
import "./pathways.css";

export { emptySession, type CheckinSession } from "./drafts";

/** What became of a check-in handed to the plan: kept or not, and any older terms it pushed out. */
export type SaveResult = { saved: boolean; dropped: string[] };

type Props = {
  soc: string;
  title: string;
  lifeStage: LifeStage;
  /** The chosen trail: its credits, pace, milestones and stages shape the check-in. */
  trail: Trail;
  skills: string[];
  history: SavedCheckin[];
  session: CheckinSession;
  onSession: (session: CheckinSession) => void;
  /** Stores the check-in in the plan. `saved` is false when the browser would not keep it. */
  onSaveCheckin: (checkin: SavedCheckin) => SaveResult;
  /** Ticked milestone ids, and the way to tick one. */
  milestonesDone: readonly string[];
  onToggleMilestone: (id: string) => void;
  yearsCompleted: number;
  /** Credits completed, when the student gave them: the single source for progress. */
  credits: number | null;
  onCredits: (credits: number | null) => void;
  onBack: () => void;
  onPlan: () => void;
};

const METHODS: Record<CourseList["method"], string> = {
  pattern: "Read by matching the text. No language model was used.",
  text_model: "Read by the class language model. Check every row against your original list.",
  vision_model: "Read from your image by the class vision model. Check every row against the picture.",
};

const count = (value: number, noun: string) => `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : noun.endsWith("s") ? "es" : "s"}`;

/** The wording that changes between a high-school list ("classes") and a college one ("courses"). */
function words(lifeStage: LifeStage) {
  const school = lifeStage === "high_school";
  return {
    noun: school ? "class" : "course",
    termLabel: school ? "Term or school year" : "Term",
    loadLabel: school ? "Classes you take at a time" : "Usual load, in credits",
    loadHelp: school ? "Between 1 and 10. Most schedules have 5 to 8." : "Between 3 and 24. Full time is usually 12 to 15.",
    pasteLabel: school ? "Type or paste the classes you can choose from" : "Paste the classes you can choose from",
    pasteHelp: school ? "One class per line. You don’t need course codes or credits." : "One course per line works best. You can fix anything afterwards.",
    placeholder: school ? "Algebra 2\nChemistry\nEnglish 11\nAnatomy and Physiology" : "BIOL 201 Human Anatomy 4 credits\nCHEM 110 General Chemistry 4 credits\nENGL 102 College Writing II 3 credits",
    listIntro: school
      ? <>Fix anything we got wrong, and tick the classes your school <strong>requires</strong> you to take. We can’t see your graduation requirements, so we rely on you for that.</>
      : <>Fix anything we got wrong, and tick the classes your program <strong>requires</strong>. We can’t see your degree plan, so we rely on you for that.</>,
    completedLabel: school ? "Classes you’ve finished" : "Completed courses",
    completedPlaceholder: school ? "Biology\nAlgebra 1\nEnglish 10" : "BIOL 101 Intro Biology\nENGL 101 College Writing I",
  };
}

type FlowProps = Pick<Props, "soc" | "lifeStage" | "trail" | "skills" | "session" | "onSession" | "onSaveCheckin" | "milestonesDone" | "onCredits" | "onPlan">;

/** Read a transcript (pasted or as an image) into the completed list, through the same reader as the class list. */
function TranscriptImport({ lifeStage, onAdd, onCredits }: { lifeStage: LifeStage; onAdd: (names: string[]) => number; onCredits: ((credits: number) => void) | null }) {
  const read = useAction();
  const [text, setText] = useState("");
  const [note, setNote] = useState<{ lines: string[]; credits: number | null } | null>(null);
  const [problem, setProblem] = useState("");
  const fit = fitCourseText(text, COURSE_TEXT_LIMIT);
  const accept = (list: CourseList, source: string) => {
    if (!list.courses.length) { setProblem(`We couldn’t find any classes in that ${source}. Type them into the box above instead, one per line.`); return; }
    const added = onAdd(list.courses.map(courseName));
    const total = list.courses.reduce((sum, course) => sum + (typeof course.credits === "number" ? course.credits : 0), 0);
    const lines = [`Read ${count(list.courses.length, "class")} and added ${added} to your finished list. Check them: delete any you didn’t pass or are still taking.`, METHODS[list.method], ...list.warnings];
    if (fit.cutCharacters && source === "text") lines.push(`Only the first part was read: ${count(fit.cutLines, "line")} were over the ${COURSE_TEXT_LIMIT.toLocaleString("en-US")}-character limit.`);
    if (list.dropped > 0 && !list.warnings.length) lines.push(`${count(list.dropped, "class")} more were found but left out: a list holds ${MAX_COURSES}.`);
    setNote({ lines, credits: onCredits && total > 0 ? Math.round(total) : null });
  };
  const readText = async () => {
    if (!text.trim() || read.busy) return;
    setProblem(""); setNote(null);
    const list = await read.run((signal) => readCourseText(fit.text, signal, lifeStage));
    if (list) accept(list, "text");
  };
  const readImage = async (file: File | undefined) => {
    if (!file || read.busy) return;
    const issue = validateCourseImage(file);
    setNote(null);
    if (issue) { read.reset(); setProblem(issue); return; }
    setProblem("");
    const list = await read.run((signal) => readCourseImage(file, signal));
    if (list) accept(list, "image");
  };
  const failure = problem || (read.error ? `${problemText(read.error, "reading your transcript").title} ${problemText(read.error, "reading your transcript").detail}` : "");
  return <div className="pw-transcript">
    <p className="pw-privacy">A transcript shows grades. Delete them first if you’d rather not send them: we only keep the class names. The text or image may be sent to the class model server to be read.</p>
    <div className="pw-block">
      <label htmlFor="pw-transcript-text">Paste your transcript or a list of finished classes</label>
      <textarea id="pw-transcript-text" rows={4} value={text} onChange={(event) => setText(event.target.value)} />
      <div className="pw-inline-actions">
        <ActionButton action={read} busyLabel="Reading…" disabled={!text.trim()} onClick={() => { void readText(); }}>Read finished classes</ActionButton>
      </div>
    </div>
    <div className="pw-block pw-upload">
      <label htmlFor="pw-transcript-image">Or upload a picture of it <span className="pw-beta">Beta</span></label>
      <input id="pw-transcript-image" type="file" accept="image/png,image/jpeg,image/webp" disabled={read.busy}
        onChange={(event) => { void readImage(event.target.files?.[0]); event.target.value = ""; }} />
    </div>
    {failure && <p className="pw-error" role="alert">{failure}</p>}
    {note && <div className="pw-read-note" role="status">
      <ul>{note.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {note.credits !== null && onCredits && <p>The credits on those rows add up to {note.credits}. If that is everything you’ve finished:{" "}
        <button type="button" className="pw-link" onClick={() => { if (note.credits !== null) onCredits(note.credits); setNote({ lines: note.lines, credits: null }); }}>use {note.credits} as my credits completed</button></p>}
    </div>}
  </div>;
}

/** The class-by-class flow: this term, the list on offer, what is finished, then advice. */
function ClassFlow({ soc, lifeStage, trail, skills, session, onSession, onSaveCheckin, milestonesDone: ticked, onCredits, onPlan }: FlowProps) {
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
  const text = words(lifeStage);
  const unit: LoadUnit = session.loadUnit;
  const limits = LOAD_LIMITS[unit];

  const set = (patch: Partial<CheckinSession>) => onSession({ ...latest.current, ...patch });
  const accept = (list: CourseList, emptyMessage: string, notes: string[]) => {
    if (!list.courses.length) {
      setReadProblem(emptyMessage);
      setReadNote(list.warnings.length || notes.length ? { method: "", notes, warnings: list.warnings } : null);
      return;
    }
    const merged = addCourses(latest.current.courses, list.courses);
    set({ courses: merged.courses });
    const outcome = [`Added ${count(merged.added, text.noun)}.`];
    if (merged.repeated) outcome.push(`${count(merged.repeated, text.noun)} already on your list: left as you had ${merged.repeated === 1 ? "it" : "them"}.`);
    if (merged.overLimit) outcome.push(`${count(merged.overLimit, text.noun)} left out: a list holds ${MAX_COURSES}. Remove the ones you won’t take, then read again.`);
    if (list.dropped > 0 && !list.warnings.length) outcome.push(`${count(list.dropped, text.noun)} more were found but left out: the reader stops at ${MAX_COURSES}.`);
    setReadNote({ method: METHODS[list.method], notes: [...outcome, ...notes], warnings: list.warnings });
    window.setTimeout(() => listHeading.current?.focus(), 0);
  };

  const fit = fitCourseText(session.text, COURSE_TEXT_LIMIT);
  const readText = async () => {
    if (!session.text.trim() || read.busy) return;
    setReadKind("text"); setReadProblem(""); setReadNote(null);
    const list = await read.run((signal) => readCourseText(fit.text, signal, lifeStage));
    if (!list) return;
    accept(list, `We couldn’t find any ${text.noun === "class" ? "classes" : "courses"} in that text. Check that each line has a ${text.noun} name, or add them by hand below.`,
      fit.cutCharacters ? [`Only the first part was read. ${count(fit.cutLines, "line")} (${count(fit.cutCharacters, "character")}) were over the ${COURSE_TEXT_LIMIT.toLocaleString("en-US")}-character limit. Delete the lines already read and press “Read my list” again for the rest.`] : []);
  };

  const readImage = async (file: File | undefined) => {
    if (!file || read.busy) return;
    const problem = validateCourseImage(file);
    if (problem) { read.reset(); setReadProblem(problem); setReadNote(null); return; }
    if (typeof URL.createObjectURL === "function") setPreview({ url: URL.createObjectURL(file), name: file.name });
    setReadKind("image"); setReadProblem(""); setReadNote(null);
    const list = await read.run((signal) => readCourseImage(file, signal));
    if (list) accept(list, "We couldn’t read any classes from that image. Paste the list as text instead.", []);
  };

  const courses = cleanCourses(session.courses);
  const canAdvise = courses.length > 0 && session.term.trim().length > 0;
  const advise = async () => {
    if (!canAdvise || advising.busy) return;
    const term = session.term.trim().replace(/\s+/g, " ");
    const load = clampLoad(session.load, unit);
    setSaved(null);
    const request: CourseAdviceRequest = { soc, trail_rating: trail.rating, term, courses, completed: parseCompleted(session.completed), load, load_unit: unit, life_stage: lifeStage, skills };
    const advice = await advising.run((signal) => adviseCourses(request, signal));
    if (!advice) return;
    set({ advice, advisedCourses: courses, load });
    setSaved(onSaveCheckin(toSavedCheckin(term, load, unit, courses, advice, nextMilestones(trail.milestones, ticked).map((item) => item.id))));
    window.setTimeout(() => resultHeading.current?.focus(), 0);
  };

  const readingImage = read.busy && readKind === "image";
  const slowImage = useSlow(readingImage);
  let readFailure = readProblem;
  if (!readFailure && read.error) {
    const problem = problemText(read.error, readKind === "image" ? "reading your screenshot" : "reading your list");
    readFailure = readKind === "image" && read.error.kind === "server" ? "We couldn’t read that image. Paste the list as text instead. It’s the more reliable way."
      : `${problem.title} ${problem.detail}${read.error.kind === "cancelled" ? "" : ` You can also add your ${text.noun === "class" ? "classes" : "courses"} by hand below.`}`;
  }
  const adviceProblem = advising.error ? problemText(advising.error, "getting advice") : null;
  const completed = parseCompleted(session.completed);
  const stale = session.advice !== null && JSON.stringify(courses) !== JSON.stringify(session.advisedCourses);
  const addCompleted = (names: string[]): number => {
    const merged = parseCompleted([...parseCompleted(latest.current.completed), ...names].join("\n"));
    const added = merged.length - parseCompleted(latest.current.completed).length;
    set({ completed: merged.join("\n") });
    return added;
  };

  return <>
    <section className="pw-panel" aria-labelledby="pw-term-title">
      <h2 id="pw-term-title">1. This term</h2>
      <div className="pw-term-row">
        <div className="pw-block"><label htmlFor="pw-term">{text.termLabel}</label>
          <input id="pw-term" value={session.term} maxLength={40} placeholder="e.g. Spring 2027" onChange={(event) => set({ term: event.target.value })} /></div>
        <div className="pw-block"><label htmlFor="pw-load">{text.loadLabel}</label>
          <input id="pw-load" type="number" min={limits.min} max={limits.max} step={1} inputMode="numeric" value={session.load} aria-describedby="pw-load-help"
            onChange={(event) => set({ load: event.target.value === "" ? 0 : Number(event.target.value) })} onBlur={() => set({ load: clampLoad(session.load, unit) })} />
          <small id="pw-load-help">{text.loadHelp}</small></div>
      </div>
    </section>

    <section className="pw-panel" aria-labelledby="pw-bring-title">
      <h2 id="pw-bring-title">2. Bring your classes</h2>
      <p className="pw-privacy">Your list, and any screenshot you upload, may be sent to the class model server to be read. Leave out anything you don’t want to share.</p>
      <div className="pw-block">
        <label htmlFor="pw-paste">{text.pasteLabel}</label>
        <textarea id="pw-paste" rows={7} value={session.text} aria-describedby="pw-paste-limit" placeholder={text.placeholder}
          onChange={(event) => set({ text: event.target.value })} />
        <small id="pw-paste-limit" className={fit.cutCharacters ? "pw-field-problem" : undefined}>{fit.cutCharacters
          ? `That’s ${count(session.text.length, "character")}. We can read ${COURSE_TEXT_LIMIT.toLocaleString("en-US")} at a time, so the last ${count(fit.cutLines, "line")} (${count(fit.cutCharacters, "character")}) won’t be read this time. Nothing is deleted from the box.`
          : `We can read up to ${COURSE_TEXT_LIMIT.toLocaleString("en-US")} characters at a time.${session.text ? ` This is ${session.text.length.toLocaleString("en-US")}.` : ""}`}</small>
        <div className="pw-inline-actions">
          <ActionButton action={{ busy: read.busy && readKind === "text", cancel: read.cancel }} busyLabel="Reading your list…" disabled={!session.text.trim() || read.busy} onClick={() => { void readText(); }}>{read.error && readKind === "text" ? "Try again" : "Read my list"}</ActionButton>
          <small>{text.pasteHelp}</small>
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
      <p>{text.listIntro}</p>
      {readNote && <div className="pw-read-note" role="status">
        {readNote.method && <p>{readNote.method}</p>}
        {readNote.notes.length + readNote.warnings.length > 0 && <ul>{[...readNote.notes, ...readNote.warnings].map((line, index) => <li key={index}>{line}</li>)}</ul>}
      </div>}
      <div className={preview ? "pw-list-with-preview" : ""}>
        <div>
          {!session.courses.length && <p className="pw-state">Nothing here yet. Paste your list above, or add your classes one at a time.</p>}
          <CourseEditor courses={session.courses} unit={unit} onChange={(next) => set({ courses: next })} />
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
        <label htmlFor="pw-completed">{text.completedLabel} <span>Optional · one per line</span></label>
        <textarea id="pw-completed" rows={4} value={session.completed} maxLength={8000} placeholder={text.completedPlaceholder} onChange={(event) => set({ completed: event.target.value })} />
      </div>
      <Fold id="pw-transcript" level="h3" title="Bring them in from a transcript" hint="Paste it or upload a picture">
        <TranscriptImport lifeStage={lifeStage} onAdd={addCompleted} onCredits={lifeStage === "high_school" ? null : (credits) => onCredits(clampCredits(credits))} />
      </Fold>
      <div className="pw-inline-actions">
        <ActionButton action={advising} busyLabel="Weighing your options…" disabled={!canAdvise} onClick={() => { void advise(); }}>{advising.error ? "Try again" : session.advice ? "Get advice again" : "Get advice"}</ActionButton>
        {!courses.length && <small>Add at least one {text.noun} first.</small>}
        {courses.length > 0 && !session.term.trim() && <small>Name the term first.</small>}
      </div>
      {adviceProblem && <p className="pw-error" role="alert"><strong>{adviceProblem.title}</strong> {advising.error?.kind === "not_found" ? "Go back to the trail map to check your plan. Your list is still here." : `${adviceProblem.detail} Your list is still here.`}</p>}
    </section>

    {session.advice && <section className="pw-panel pw-advice-panel" aria-labelledby="pw-advice-title">
      <h2 id="pw-advice-title" ref={resultHeading} tabIndex={-1}>Advice for {session.term.trim() || "this term"}</h2>
      {stale && <p className="pw-generic" role="status">You’ve changed the list since this advice. Press “Get advice again” to refresh it.</p>}
      {saved && saved.saved && <p className="pw-saved" role="status">Saved to your plan on this device.{saved.dropped.length > 0 && ` We keep your ${MAX_CHECKINS} most recent check-ins, so ${saved.dropped.join(" and ")} ${saved.dropped.length === 1 ? "was" : "were"} removed to make room.`}</p>}
      {saved && !saved.saved && <p className="pw-error" role="status">We couldn’t save this in your browser. Print My plan to keep a copy.</p>}
      <CourseAdviceView advice={session.advice} courses={session.advisedCourses} term={session.term.trim() || "this term"} load={clampLoad(session.load, unit)} unit={unit} lifeStage={lifeStage} />
      <div className="pw-inline-actions">
        <button type="button" className="primary-button" onClick={onPlan}>See it in my plan <span aria-hidden="true">→</span></button>
      </div>
    </section>}
    {completed.length > 0 && !session.advice && <p className="pw-note">{count(completed.length, "finished class")} will be left out of the advice.</p>}
  </>;
}

/** College only: how far through the trail's credits the student is, from the credits they say they have finished. */
function ProgressPanel({ trail, yearsCompleted, credits, usualLoad, onCredits }: { trail: Trail; yearsCompleted: number; credits: number | null; usualLoad: number; onCredits: (credits: number | null) => void }) {
  const [typed, setTyped] = useState(credits === null ? "" : String(credits));
  useEffect(() => { setTyped((current) => credits === null ? (current.trim() && /^\d{1,3}$/.test(current.trim()) ? "" : current) : Number(current) === credits ? current : String(credits)); }, [credits]);
  const estimated = credits === null;
  const completed = credits ?? creditsFromYears(yearsCompleted);
  const progress = creditProgress(completed, trail.credits_total, trail.credits_per_term, usualLoad);
  const problem = typed.trim() !== "" && !/^\d{1,3}$/.test(typed.trim());
  const change = (text: string) => {
    setTyped(text);
    if (!text.trim()) onCredits(null);
    else if (/^\d{1,3}$/.test(text.trim())) onCredits(clampCredits(Number(text)));
  };
  return <section className="pw-panel pw-progress" aria-labelledby="pw-progress-title">
    <h2 id="pw-progress-title">Your progress</h2>
    <div className="pw-progress-row">
      <div className="pw-block">
        <label htmlFor="pw-progress-credits">Credits completed</label>
        <input id="pw-progress-credits" inputMode="numeric" autoComplete="off" maxLength={3} value={typed} placeholder={`about ${creditsFromYears(yearsCompleted)}`}
          aria-describedby="pw-progress-help" aria-invalid={problem || undefined} onChange={(event) => change(event.target.value)} />
        <small id="pw-progress-help" className={problem ? "pw-field-problem" : undefined}>{problem ? "Credits should be a whole number from 0 to 240."
          : estimated ? `From your transcript or degree audit. Until you enter it we go by ${yearsCompleted} ${yearsCompleted === 1 ? "year" : "years"} completed, at 30 credits a year.`
            : "From your transcript or degree audit. This is the number the trail map uses too."}</small>
      </div>
      {progress ? <div className="pw-progress-result" role="status">
        <progress max={progress.total} value={progress.completed} aria-label="Credits completed on this trail">{progress.percent}%</progress>
        {progressSentences(progress, usualLoad, trail.credits_per_term, estimated).map((line, index) => <p key={index}>{line}</p>)}
      </div> : <p className="pw-note">{trail.credits_total === null
        ? "This trail isn’t counted in credits, so there is no percent to show. Your milestones in My plan track it instead."
        : "Enter your credits to see how far along you are."}</p>}
    </div>
    {progress && <p className="pw-note">Worked out in your browser from the credits this trail takes ({progress.total}){trail.credits_per_term ? ` and the ${trail.credits_per_term} a term it assumes` : ""}. Whether each of your credits counts is up to your school: ask your academic advisor for a degree audit.</p>}
  </section>;
}

/** Graduate school and work: the milestones come first, and ticking them is the check-in. */
function MilestonePanel({ heading, intro, trail, term, onTerm, ticked, onToggle, onSave }: { heading: string; intro: string; trail: Trail; term: string; onTerm: (term: string) => void; ticked: readonly string[]; onToggle: (id: string) => void; onSave: () => SaveResult }) {
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const done = milestonesDone(trail.milestones, ticked);
  return <section className="pw-panel" aria-labelledby="pw-next-title">
    <h2 id="pw-next-title">{heading}</h2>
    <p>{intro}</p>
    {trail.milestones.length > 0 ? <>
      <p className="pw-note">{done} of {trail.milestones.length} done. Ticks are saved with your plan, in this browser.</p>
      <MilestoneList idPrefix="pw-checkin-ms" milestones={trail.milestones} done={ticked} onToggle={onToggle} />
    </> : <p className="pw-state">We don’t have step-by-step milestones for this trail yet. The stages below are the outline to work from.</p>}
    <div className="pw-term-row pw-term-save">
      <div className="pw-block"><label htmlFor="pw-ms-term">This check-in is for</label>
        <input id="pw-ms-term" value={term} maxLength={40} placeholder="e.g. Spring 2027" onChange={(event) => { setSaved(null); onTerm(event.target.value); }} /></div>
      <div className="pw-inline-actions"><button type="button" className="primary-button" disabled={!term.trim()} onClick={() => setSaved(onSave())}>Save this check-in</button></div>
    </div>
    {saved && saved.saved && <p className="pw-saved" role="status">Saved to your plan on this device.</p>}
    {saved && !saved.saved && <p className="pw-error" role="status">We couldn’t save this in your browser. Print My plan to keep a copy.</p>}
  </section>;
}

export function CheckInScreen(props: Props) {
  const { title, lifeStage, trail, history, session, onSession, onBack, onPlan } = props;
  const unit = loadUnitFor(lifeStage);
  // The load is counted in classes at high school and credits everywhere else.
  useEffect(() => {
    if (session.loadUnit !== unit) onSession({ ...session, loadUnit: unit, load: LOAD_LIMITS[unit].usual, advice: null, advisedCourses: [] });
  }, [session, unit, onSession]);
  const previous = previousCheckin(history, session.term);
  const completed = parseCompleted(session.completed);
  const past = [...history].reverse();
  const classes = lifeStage === "high_school" || lifeStage === "college";
  const saveMilestones = (): SaveResult => props.onSaveCheckin(milestoneCheckin(session.term, nextMilestones(trail.milestones, props.milestonesDone).map((item) => item.id)));
  const flow = <ClassFlow soc={props.soc} lifeStage={lifeStage} trail={trail} skills={props.skills} session={session} onSession={onSession}
    onSaveCheckin={props.onSaveCheckin} milestonesDone={props.milestonesDone} onCredits={props.onCredits} onPlan={onPlan} />;
  const training = trail.stages.filter((stage) => stage.kind !== "work");

  return <main id="main" className="paths-page pw-page pw-checkin">
    <div className="paths-heading-row">
      <div><p className="kicker">Step 3 · Check-in</p><h1 tabIndex={-1}>{classes ? "What to take next." : "Where you are, and what’s next."}</h1>
        <p>{lifeStage === "high_school" ? <>Bring the classes you can choose from. We’ll say which ones build toward <strong>{title}</strong>, and what to ask your school counsellor.</>
          : lifeStage === "college" ? <>Bring the classes on offer this term. We’ll say which ones build toward <strong>{title}</strong> on the <RatingBadge rating={trail.rating} compact /> trail ({trail.name}).</>
            : <>Your trail to <strong>{title}</strong> is the <RatingBadge rating={trail.rating} compact /> trail ({trail.name}). Tick what’s done, then see what comes next.</>}</p></div>
      <PathwayProgress current="checkin" />
    </div>

    <div className="pw-checkin-layout">
      <div className="pw-checkin-main">
        {lifeStage === "college" && <ProgressPanel trail={trail} yearsCompleted={props.yearsCompleted} credits={props.credits} usualLoad={clampLoad(session.load, "credits")} onCredits={props.onCredits} />}
        {classes && session.loadUnit === unit && flow}
        {lifeStage === "graduate_or_professional" && <>
          <MilestonePanel heading="Before you apply, and after" intro="Prerequisites, tests and applications come first at this stage. Tick what you’ve done. The next three open steps lead My plan."
            trail={trail} term={session.term} onTerm={(term) => onSession({ ...session, term })} ticked={props.milestonesDone} onToggle={props.onToggleMilestone} onSave={saveMilestones} />
          <Fold id="pw-classes" title="Taking classes this term?" hint="Get course advice for them">
            <div className="pw-checkin-main">{session.loadUnit === unit && flow}</div>
          </Fold>
        </>}
        {lifeStage === "workforce" && <>
          <MilestonePanel heading="Your next steps" intro="You told us you’re working, so there’s no class schedule to plan. Tick what you’ve done. The next three open steps lead My plan."
            trail={trail} term={session.term} onTerm={(term) => onSession({ ...session, term })} ticked={props.milestonesDone} onToggle={props.onToggleMilestone} onSave={saveMilestones} />
          <section className="pw-panel" aria-labelledby="pw-training-title">
            <h2 id="pw-training-title">Training on this trail</h2>
            {training.length > 0 ? <>
              <p>The schooling, training, exams and licences this trail asks for, in order. Providers, dates and fees are theirs to tell you: ask the program or your state’s licensing board.</p>
              <StageList trail={{ ...trail, stages: training }} />
            </> : <p>This trail has no separate training stage: you learn on the job.</p>}
          </section>
        </>}
      </div>

      <aside className="pw-checkin-side" aria-label="Your check-in history">
        {previous && <section className="pw-panel pw-since">
          <h2>Since your last check-in</h2>
          {sinceLastCheckin(previous, completed).map((line, index) => <p key={index}>{line}</p>)}
          {classes && previous.schedule.length > 0 && <>
            <ul>{previous.schedule.map((item, index) => <li key={index}>{item}</li>)}</ul>
            <button type="button" className="text-button" onClick={() => onSession({ ...session, completed: [...completed, ...previous.schedule.filter((item) => !completed.some((done) => done.toLowerCase() === item.toLowerCase()))].join("\n") })}>I finished these: add to completed</button>
          </>}
        </section>}
        <section className="pw-panel pw-history">
          <h2>Past check-ins</h2>
          {!past.length && <p>None yet. Each check-in is saved in this browser so next term starts from here.</p>}
          {past.map((item) => <details key={`${item.term}-${item.saved_at}`}>
            <summary><strong>{item.term}</strong> <span>{formatSavedDate(item.saved_at)}{item.schedule.length > 0 ? ` · ${formatLoad(item.load_credits, item.load_unit ?? "credits")}` : ""}</span></summary>
            {item.schedule.length > 0 ? <ul>{item.schedule.map((course, index) => <li key={index}>{course}</li>)}</ul> : <p>No class schedule in this check-in.</p>}
            {item.picks.length > 0 && <p className="pw-note">{item.picks.map((pick) => `${pick.title}: ${VERDICTS[pick.verdict].label}`).join(" · ")}</p>}
          </details>)}
        </section>
      </aside>
    </div>

    <div className="quest-footer pw-footer">
      <button className="text-button" type="button" onClick={onBack}>← Back to trail map</button>
      <div><button className="primary-button" type="button" onClick={onPlan}>Go to my plan →</button></div>
    </div>
  </main>;
}
