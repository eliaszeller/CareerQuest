import { useEffect, useRef, useState, type FormEvent } from "react";
import { approveProfile } from "./api";
import { ResumeImport } from "./CharacterBuilder";
import type { CareerSuggestions } from "../careers/contract";
import type { Grade } from "../pathways/contract";
import type { CharacterProfile } from "./model";
import { COLLEGE_YEARS, GRADES, quickStartIssues, quickStartProfile, quickStartProgress, STAGE_CHOICES, type QuickDraft } from "./quickStartModel";

export type QuickStartResult = { profile: CharacterProfile; grade: Grade | null; years: number | null; credits: number | null };

type Props = {
  /** The character so far. Anything the full builder added is kept. */
  profile: CharacterProfile;
  draft: QuickDraft;
  onDraft: (draft: QuickDraft) => void;
  onDone: (result: QuickStartResult) => void;
  /** A résumé was read: the student goes straight to reviewing what was pulled out of it. */
  onResumeImport: (profile: CharacterProfile, warnings: string[], suggestions: CareerSuggestions | null) => void;
  /** A résumé has been imported before, so this upload replaces it. */
  hasResume?: boolean;
  onBack: () => void;
};

/** The front door: three questions, then straight to the destination screen. */
export function QuickStart({ profile, draft, onDraft, onDone, onResumeImport, hasResume = false, onBack }: Props) {
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const request = useRef<AbortController | null>(null);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  const set = (patch: Partial<QuickDraft>) => { setProblems([]); onDraft({ ...draft, ...patch }); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const issues = quickStartIssues(draft);
    if (issues.length) { setProblems(issues); window.setTimeout(() => alert.current?.focus(), 0); return; }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setProblems([]);
    try {
      const approved = await approveProfile(quickStartProfile(profile, draft), controller.signal);
      if (!controller.signal.aborted) onDone({ profile: approved, ...quickStartProgress(draft) });
    } catch (reason) {
      if (controller.signal.aborted) return;
      setProblems([reason instanceof Error ? reason.message : "We couldn’t set that up. Please try again."]);
      window.setTimeout(() => alert.current?.focus(), 0);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return <main id="main" className="quest-page pw-page pw-quick">
    <div className="quest-heading-row">
      <div><p className="kicker">Quick start · about a minute</p><h1 tabIndex={-1}>Three quick questions.</h1>
        <p className="pw-lede">No account needed. Answer three questions, or use a resume to bring in education, experience, and skills for you to review.</p></div>
    </div>
    <section className="pw-panel pw-resume-upload" aria-labelledby="resume-upload-title">
      <div className="pw-resume-upload-heading">
        <div><p className="kicker">Optional shortcut</p><h2 id="resume-upload-title">{hasResume ? "Replace your resume." : "Upload your resume."}</h2></div>
        <p>{hasResume ? "A new file replaces the suggestions you haven’t confirmed yet." : "We’ll turn it into suggestions for you to review. You won’t be asked for it again."}</p>
      </div>
      <ResumeImport onImport={onResumeImport} />
    </section>
    <div className="pw-or" aria-hidden="true"><span>or answer three questions</span></div>
    <form className="pw-panel pw-quick-form" onSubmit={(event) => { void submit(event); }} noValidate>
      <div className="pw-block">
        <label htmlFor="qs-name"><span className="pw-quick-number" aria-hidden="true">1</span> What should we call you?</label>
        <input id="qs-name" autoComplete="nickname" maxLength={80} value={draft.name} placeholder="A first name or nickname is enough" onChange={(event) => set({ name: event.target.value })} />
      </div>

      <fieldset className="pw-block">
        <legend><span className="pw-quick-number" aria-hidden="true">2</span> Where are you right now?</legend>
        <div className="pw-option-grid">
          {STAGE_CHOICES.map((choice) => <label key={choice.id} className={draft.stage === choice.id ? "selected" : ""}>
            <input type="radio" name="qs-stage" value={choice.id} checked={draft.stage === choice.id} onChange={() => set({ stage: choice.id })} />
            <span><strong>{choice.label}</strong><small>{choice.hint}</small></span>
          </label>)}
        </div>
      </fieldset>
      {draft.stage === "high_school" && <fieldset className="pw-block pw-quick-sub">
        <legend>Which grade?</legend>
        <div className="choice-chips">
          {GRADES.map((grade) => <button key={grade} type="button" className={draft.grade === grade ? "selected" : ""} aria-pressed={draft.grade === grade}
            onClick={() => set({ grade })}>Grade {grade}</button>)}
        </div>
      </fieldset>}
      {draft.stage === "college" && <div className="pw-quick-sub">
        <fieldset className="pw-block">
          <legend>Which year?</legend>
          <div className="choice-chips">
            {COLLEGE_YEARS.map((year) => <button key={year.years} type="button" className={draft.collegeYear === year.years ? "selected" : ""} aria-pressed={draft.collegeYear === year.years}
              onClick={() => set({ collegeYear: year.years })}>{year.label}</button>)}
          </div>
        </fieldset>
        <div className="pw-block">
          <label htmlFor="qs-credits">Credits completed <span>Optional</span></label>
          <input id="qs-credits" inputMode="numeric" autoComplete="off" maxLength={5} value={draft.credits} placeholder="e.g. 45" aria-describedby="qs-credits-help" onChange={(event) => set({ credits: event.target.value })} />
          <small id="qs-credits-help">If you know it. It’s on your transcript or degree audit. Leave it blank and we’ll go by your year.</small>
        </div>
      </div>}

      <div className="pw-block">
        <label htmlFor="qs-interests"><span className="pw-quick-number" aria-hidden="true">3</span> What are you into? <span>Optional</span></label>
        <textarea id="qs-interests" rows={3} maxLength={600} value={draft.interests} aria-describedby="qs-interests-help"
          placeholder="e.g. biology, helping people, fixing things, drawing" onChange={(event) => set({ interests: event.target.value })} />
        <small id="qs-interests-help">A few interests or school subjects, in your own words. Commas between them help. Not sure? Leave it blank and take the short survey on the next screen.</small>
      </div>

      {problems.length > 0 && <div className="pw-error" role="alert" ref={alert} tabIndex={-1}>
        {problems.length === 1 ? problems[0] : <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      </div>}
      <div className="pw-inline-actions">
        <button className="primary-button" type="submit" aria-disabled={busy || undefined}>{busy ? "Setting up…" : "Show me careers"} <span aria-hidden="true">→</span></button>
        <small>These answers stay in this browser tab. Nothing is saved on a server.</small>
      </div>
    </form>
    <div className="quest-footer"><button className="text-button" type="button" disabled={busy} onClick={onBack}>← Back home</button></div>
  </main>;
}
