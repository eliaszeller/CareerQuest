import { useEffect, useRef, useState } from "react";
import catalog from "./catalog.json";
import type { SurveyResult } from "./contract";
import { DialogueBox } from "../guide/DialogueBox";
import { loadDestinations } from "../pathways/api";
import type { DestinationCard, DestinationsRequest } from "../pathways/contract";
import { medianPay, surveyScores } from "../pathways/model";
import { bestLikedField, MAX_LIKED, splitFields, toggleLiked, type FieldName } from "./narrow";
import "./survey.css";

export type SurveyState = { answers: Record<string, number | null>; step: number; result: SurveyResult | null };
export const emptySurvey = (): SurveyState => ({ answers: {}, step: 0, result: null });
const choices = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree", "Not sure yet"];
// Counts come from the catalog, so the screen stays right when the backend adds questions or fields.
const SECTIONS = catalog.sections.length;
const QUESTIONS = catalog.questions.length;
/** The fewest fields a result can cover: the original seven. Newer backends add up to four more. */
const MIN_FIELDS = 7;
type Question = (typeof catalog.questions)[number];
/** An either/or question lists its own options; every other statement uses the agree scale. */
const optionsFor = (q: Question): readonly string[] | null => ("options" in q && Array.isArray(q.options) ? q.options : null);
/** The labels a question offers, with the value each one sends: a 1-based position, or null for Not sure yet. */
const answersFor = (q: Question): { label: string; value: number | null }[] => {
  const options = optionsFor(q);
  return options ? [...options.map((label, index) => ({ label, value: index + 1 })), { label: "Not sure yet", value: null }]
    : choices.map((label, index) => ({ label, value: index === 5 ? null : index + 1 }));
};

export function JohnBusiness({ children }: { children: string | string[] }) {
  return <DialogueBox lines={typeof children === "string" ? [children] : children} />;
}

const PREFERENCE_TITLES = { work_style: "How you like to work", learning: "Learning preferences", location: "Location preferences" } as const;
/** What a person chose, in the words they saw: an either/or option, or a point on the agree scale. */
function responseLabel(questionId: string, response: number | null): string {
  if (response === null) return "Not sure yet";
  const question = catalog.questions.find(q => q.id === questionId);
  const options = question ? optionsFor(question) : null;
  return (options ? options[response - 1] : choices[response - 1]) ?? "Not sure yet";
}

type Signal = SurveyResult["careers"][number];
/** What the destinations search may know about the student when it suggests careers to narrow down. */
export type NarrowProfile = Pick<DestinationsRequest, "profile_text" | "skills">;
type Narrowing = { status: "idle" | "loading" | "ready" | "failed"; groups: Array<{ field: FieldName; careers: DestinationCard[] }> };

type SurveyProps = {
  state: SurveyState;
  onChange: (state: SurveyState) => void;
  onExit: () => void;
  onChoose: (career: string, job?: string) => void;
  /** Sent with the example-career search in "Narrow it down". */
  profile?: NarrowProfile;
  /** The student has picked careers to compare: open Destination in `field` with them shortlisted. Without it the step is left out. */
  onNarrow?: (field: string, socs: string[]) => void;
};

export function Survey({ state, onChange, onExit, onChoose, profile, onNarrow }: SurveyProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [narrowing, setNarrowing] = useState<Narrowing>({ status: "idle", groups: [] });
  const [liked, setLiked] = useState<string[]>([]);
  const narrowRequest = useRef<AbortController | null>(null);
  useEffect(() => () => narrowRequest.current?.abort(), []);
  // New answers are a new result: the old examples no longer belong to it.
  useEffect(() => { narrowRequest.current?.abort(); setNarrowing({ status: "idle", groups: [] }); setLiked([]); }, [state.result]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [state.step, state.result]);
  const section = catalog.sections[state.step];
  const questions = catalog.questions.filter(q => q.section === section.id);
  const complete = questions.every(q => Object.hasOwn(state.answers, q.id));
  const advance = async () => {
    if (!complete) { setError("Choose a response for each statement. Not sure yet is always an option."); return; }
    setError("");
    if (state.step < SECTIONS - 1) { onChange({ ...state, step: state.step + 1 }); return; }
    const request = new AbortController(); controller.current = request;
    const timeout = window.setTimeout(() => request.abort(), 20000);
    setBusy(true);
    try {
      const response = await fetch("/api/v1/survey/results", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: catalog.version, answers: state.answers }), signal: request.signal, cache: "no-store" });
      if (!response.ok) throw new Error("request failed");
      const result: SurveyResult = await response.json();
      if (result.version !== catalog.version || !Array.isArray(result.careers) || result.careers.length < MIN_FIELDS) throw new Error("invalid result");
      onChange({ ...state, result });
    } catch { if (controller.current === request) setError("We couldn’t load your results. Your answers are still here. Check the connection and try again."); }
    finally { window.clearTimeout(timeout); setBusy(false); }
  };
  const download = () => {
    const blob = new Blob([JSON.stringify({ version: catalog.version, answers: state.answers, result: state.result }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "careerquest-survey.json"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const { top, rest } = state.result ? splitFields(state.result) : { top: [], rest: [] };
  const infoFor = (signal: Signal) => catalog.careers.find(item => item.id === signal.category);
  const loadExamples = async () => {
    if (!state.result) return;
    const request = new AbortController(); narrowRequest.current?.abort(); narrowRequest.current = request;
    setNarrowing({ status: "loading", groups: [] });
    try {
      const scores = surveyScores(state.result);
      const groups = await Promise.all(top.map(async signal => {
        const body: DestinationsRequest = { field: signal.category, limit: 3, ...profile };
        if (scores) body.survey_scores = scores;
        return { field: signal.category, careers: (await loadDestinations(body, request.signal)).results.slice(0, 3) };
      }));
      if (narrowRequest.current === request) setNarrowing({ status: "ready", groups });
    } catch { if (narrowRequest.current === request && !request.signal.aborted) setNarrowing({ status: "failed", groups: [] }); }
  };
  const bestField = bestLikedField(narrowing.groups, liked);
  return <main id="main" className="survey-page">
    <button className="back-button" onClick={onExit} disabled={busy}>← Back to where I was</button>
    <div className="survey-heading"><p className="kicker">Career compass · {QUESTIONS} statements · About 7 minutes</p><h1 ref={heading} tabIndex={-1}>{state.result ? "Your next directions." : "Find your direction."}</h1><p>An exploration of what you enjoy, how you work, and where you want to go. No resume or work experience required.</p></div>
    <JohnBusiness>{state.result ? "A direction is a starting point. Try one small activity, see how it feels, and keep your options open." : "Think about school, hobbies, projects, work, or everyday life. Answer for who you are today. You don’t need your whole future figured out."}</JohnBusiness>
    {state.result ? <>
      <section className="survey-summary"><h2>{state.result.has_direction ? "Your top three fields" : "Keep exploring: no clear direction yet"}</h2><p>{state.result.has_direction ? "Ranked by your answers. Suggestions, not predictions." : "Your answers are broad or still developing. We’ve listed every field alphabetically, without choosing a winner."}</p><p>{state.result.answered_count} rated · {state.result.not_sure_count} marked not sure</p><button className="text-button" onClick={() => onChange({ ...state, step: 0, result: null })}>Review my answers</button><button className="text-button" onClick={download}>Download my survey</button></section>
      {top.length > 0 && <ol className="survey-top">{top.map((career, index) => { const info = infoFor(career); return <li className="survey-career survey-pick" key={career.category}><p className="kicker">{index === 0 || career.score === top[0].score ? "Strongest signal" : `No. ${index + 1}`}</p><h2>{career.category}</h2><p className="survey-why">{career.reasons[0] ? <>Because you agreed: “{career.reasons[0]}”</> : info?.description ?? "A field your answers point toward."}</p>{info && <div className="survey-jobs"><p><strong>Example jobs</strong></p><ul>{info.roles.slice(0, 3).map(job => <li key={job}><button type="button" className="text-button" aria-label={`Search careers for ${job}`} onClick={() => onChoose(career.category, job)}>{job}</button></li>)}</ul></div>}<button className="primary-button" onClick={() => onChoose(career.category)}>Explore {career.category} →</button></li>; })}</ol>}
      {top.length > 0 && onNarrow && <section className="survey-narrow" aria-labelledby="survey-narrow-title"><h2 id="survey-narrow-title">Narrow it down</h2><p>Tap up to {MAX_LIKED} careers that sound interesting. We’ll line them up to compare.</p>
        {narrowing.status === "idle" && <button type="button" className="primary-button" onClick={() => { void loadExamples(); }}>Show me example careers</button>}
        {narrowing.status === "loading" && <p role="status">Finding example careers…</p>}
        {narrowing.status === "failed" && <p role="alert" className="survey-error">We couldn’t load example careers. <button type="button" className="text-button" onClick={() => { void loadExamples(); }}>Try again</button></p>}
        {narrowing.status === "ready" && <><div className="survey-narrow-groups">{narrowing.groups.map(group => <fieldset key={group.field}><legend>{group.field}</legend>{group.careers.length === 0 ? <p>No examples found.</p> : group.careers.map(card => { const on = liked.includes(card.soc); return <button key={card.soc} type="button" className={on ? "survey-like on" : "survey-like"} aria-pressed={on} disabled={!on && liked.length >= MAX_LIKED} onClick={() => setLiked(toggleLiked(liked, card.soc))}><span aria-hidden="true">{on ? "✓" : "+"}</span><strong>{card.title}</strong><small>{medianPay(card.pay)}</small></button>; })}</fieldset>)}</div>
          <p role="status" className="survey-narrow-count">{liked.length === 0 ? "Nothing picked yet." : `${liked.length} picked${liked.length >= MAX_LIKED ? ": that’s the most that fit side by side" : ""}.`}</p>
          {bestField && <button type="button" className="primary-button" disabled={liked.length === 0} onClick={() => onNarrow(bestField, liked)}>{liked.length === 0 ? "Pick at least one" : `Compare my picks in ${bestField} →`}</button>}</>}
      </section>}
      {rest.length > 0 && <details className="survey-others" open={!state.result.has_direction || undefined}><summary>{state.result.has_direction ? `See the other fields (${rest.length})` : `All ${rest.length} fields, A to Z`}</summary>
        <div className="survey-careers">{rest.map(career => { const info = infoFor(career); return <section className="survey-career" key={career.category}><h2>{career.category}</h2>{info && <p>{info.description}</p>}{info && <div className="survey-jobs"><ul>{info.roles.slice(0, 3).map(job => <li key={job}><button type="button" className="text-button" aria-label={`Search careers for ${job}`} onClick={() => onChoose(career.category, job)}>{job}</button></li>)}</ul></div>}<button className="primary-button" onClick={() => onChoose(career.category)}>Explore {career.category} →</button></section>; })}</div>
      </details>}
      <details className="survey-others survey-preferences"><summary>How you like to work, learn and live</summary><p>These guide how you explore. They don’t remove options.</p>{(["work_style", "learning", "location"] as const).map(kind => <div key={kind}><h3>{PREFERENCE_TITLES[kind]}</h3><ul>{(state.result![kind] ?? []).map(item => <li key={item.question_id}><span>{item.text}</span><strong>{responseLabel(item.question_id, item.response)}</strong></li>)}</ul></div>)}</details>
    </> : <>
      <div className="survey-progress"><span>Section {state.step + 1} of {SECTIONS}</span><span>{Object.keys(state.answers).length} of {QUESTIONS} responses</span><progress max={QUESTIONS} value={Object.keys(state.answers).length} aria-label="Survey responses" /></div>
      <nav className="survey-sections" aria-label="Survey sections">{catalog.sections.map((item, index) => <span key={item.id} aria-current={index === state.step ? "step" : undefined}>{index + 1}. {item.domain}</span>)}</nav>
      <form onSubmit={event => { event.preventDefault(); void advance(); }}><div className="survey-section-title"><p className="kicker">{section.domain}</p><h2>{section.title}</h2><p>{section.description}</p><p>{questions.some(q => optionsFor(q)) ? "Choose the option closer to you. “Not sure yet” is fine if it really depends." : "Choose how much you agree. “Not sure yet” is different from neutral."}</p></div>
        {questions.map(q => <fieldset className="survey-question" key={q.id} disabled={busy}><legend><span>{Number(q.id.slice(1))}.</span> {q.text}</legend><div className={optionsFor(q) ? "survey-options survey-either" : "survey-options"}>{answersFor(q).map(({ label, value }) => { return <label key={label} className={Object.hasOwn(state.answers, q.id) && state.answers[q.id] === value ? "chosen" : ""}><input type="radio" name={q.id} checked={Object.hasOwn(state.answers, q.id) && state.answers[q.id] === value} onChange={() => { setError(""); onChange({ ...state, answers: { ...state.answers, [q.id]: value }, result: null }); }} /><span>{label}</span></label>; })}</div></fieldset>)}
        {error && <p role="alert" className="survey-error">{error}</p>}<div className="survey-actions"><button type="button" className="text-button" disabled={state.step === 0 || busy} onClick={() => { setError(""); onChange({ ...state, step: state.step - 1 }); }}>← Previous section</button><button className="primary-button" disabled={busy} type="submit">{busy ? "Finding your directions…" : state.step === SECTIONS - 1 ? "See my directions →" : "Next section →"}</button></div>
      </form>
    </>}
    <details className="survey-method"><summary>How this survey works & your privacy</summary><p>These are original CareerQuest questions, not the Myers-Briggs or O*NET assessment. Responses describe interests and self-reported skills, not demonstrated ability. Version 1 uses experimental, explicit question weights; it has not been validated as a psychological test.</p><p>Work-style, learning and location responses stay separate from the career signals, and the work-style questions do not assign a personality type. Unknown answers are excluded. Broad, neutral, or sparse answers do not produce a top match. Results never determine eligibility or exclude a career.</p><p>Answers are kept in this browser tab and are sent to the local CareerQuest server to calculate results. They are not sent to an AI provider or saved on the server. Closing the tab clears them; download a copy if you want to keep them.</p></details>
  </main>;
}
