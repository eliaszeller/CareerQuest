import { useEffect, useMemo, useState } from "react";
import type { CharacterProfile } from "../character/model";
import type { SurveyResult } from "../survey/contract";
import { loadDestinations, PathwaysUnavailable } from "./api";
import type { DestinationCard, DestinationsRequest, DestinationsResponse, EducationLevel, Field } from "./contract";
import { useDebounced } from "./hooks";
import {
  buildProfileText, educationNote, FIELDS, formatSalaryInput, medianPay, parseSalary, paySource, PRIORITIES,
  profileSkills, SCHOOLING, surveyScores,
} from "./model";
import { DataNotBuilt, PathwayProgress, RememberMe } from "./parts";
import "./pathways.css";

export type DirectionMode = "know" | "idea" | "unsure";
export type DestinationPrefs = {
  mode: DirectionMode;
  query: string;
  field: Field | null;
  salary: string;
  maxEducation: EducationLevel | null;
  priorities: string[];
};

export function defaultPrefs(field: Field | null = null): DestinationPrefs {
  return { mode: "idea", query: "", field, salary: "", maxEducation: null, priorities: ["Advancement", "Income"] };
}

const MODES: ReadonlyArray<{ id: DirectionMode; label: string; lead: string }> = [
  { id: "know", label: "I know the job", lead: "Search for it by name. We’ll show its pay, entry route and outlook." },
  { id: "idea", label: "I have a rough idea", lead: "Pick a field to browse. You can still search or change fields any time." },
  { id: "unsure", label: "No idea yet", lead: "That’s a fine place to start. The survey takes about 7 minutes and gives this list something to work with." },
];

type Props = {
  profile: CharacterProfile;
  survey: SurveyResult | null;
  prefs: DestinationPrefs;
  onPrefs: (prefs: DestinationPrefs) => void;
  selectedSoc: string | null;
  remember: boolean;
  onRemember: (remember: boolean) => void;
  backLabel: string;
  onBack: () => void;
  onOpenSurvey: () => void;
  onContinue: (card: DestinationCard) => void;
};

type Load = { status: "loading" | "ready" | "unavailable" | "error"; data: DestinationsResponse | null };

function CareerCard({ card, selected, onSelect }: { card: DestinationCard; selected: boolean; onSelect: () => void }) {
  const source = paySource(card.pay);
  return <li>
    <article className={selected ? "pw-career selected" : "pw-career"}>
      <h3>{card.title}</h3>
      <p className="pw-career-summary">{card.summary}</p>
      <dl className="pw-career-facts">
        <div><dt>Typical entry</dt><dd>{educationNote(card)}</dd></div>
        <div><dt>Median pay{source ? ` · ${source}` : ""}</dt><dd>{medianPay(card.pay)}</dd></div>
        <div><dt>Outlook</dt><dd>{card.outlook ? card.outlook.label : "Not available"}</dd></div>
      </dl>
      {card.fit.reasons.length > 0 && <ul className="pw-chips">
        {card.fit.reasons.map((reason) => <li key={reason}>{reason}</li>)}
      </ul>}
      {card.salary_check && <p className={`pw-salary-note pw-salary-${card.salary_check.status}`}>{card.salary_check.note}</p>}
      <button type="button" className="pw-choose" aria-pressed={selected} onClick={onSelect}>{selected ? `✓ Chosen: ${card.title}` : `Choose ${card.title}`}</button>
    </article>
  </li>;
}

export function DestinationScreen({ profile, survey, prefs, onPrefs, selectedSoc, remember, onRemember, backLabel, onBack, onOpenSurvey, onContinue }: Props) {
  const [load, setLoad] = useState<Load>({ status: "loading", data: null });
  const [selected, setSelected] = useState<DestinationCard | null>(null);
  const query = useDebounced(prefs.query.trim(), 350);
  const targetSalary = useDebounced(parseSalary(prefs.salary), 350);
  const profileText = useMemo(() => buildProfileText(profile), [profile]);
  const skillKey = useMemo(() => profileSkills(profile).join("|"), [profile]);
  const scoreKey = useMemo(() => JSON.stringify(surveyScores(survey) ?? null), [survey]);
  const { field, maxEducation } = prefs;

  useEffect(() => {
    const controller = new AbortController();
    const request: DestinationsRequest = { skills: skillKey ? skillKey.split("|") : [], limit: 12 };
    if (query) request.query = query;
    if (field) request.field = field;
    if (profileText) request.profile_text = profileText;
    const scores = JSON.parse(scoreKey) as Record<string, number> | null;
    if (scores) request.survey_scores = scores;
    if (targetSalary !== undefined) request.target_salary = targetSalary;
    if (maxEducation) request.max_education = maxEducation;
    setLoad((current) => ({ status: "loading", data: current.data }));
    loadDestinations(request, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setLoad({ status: "ready", data }); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: error instanceof PathwaysUnavailable ? "unavailable" : "error", data: null });
      });
    return () => controller.abort();
  }, [query, field, profileText, skillKey, scoreKey, targetSalary, maxEducation]);

  const results = load.data?.results ?? [];
  // Keep the selection only while its card is still on the list.
  const chosen = selected && results.some((card) => card.soc === selected.soc) ? selected
    : results.find((card) => card.soc === selectedSoc && !selected) ?? null;
  const set = (patch: Partial<DestinationPrefs>) => onPrefs({ ...prefs, ...patch });
  const togglePriority = (item: string) => set({
    priorities: prefs.priorities.includes(item) ? prefs.priorities.filter((value) => value !== item)
      : prefs.priorities.length < 3 ? [...prefs.priorities, item] : prefs.priorities,
  });
  const mode = MODES.find((item) => item.id === prefs.mode) ?? MODES[1];
  const salaryInvalid = prefs.salary.trim() !== "" && parseSalary(prefs.salary) === undefined;

  const search = <div className="pw-block" key="search">
    <label htmlFor="pw-search">Search for a job</label>
    <input id="pw-search" type="search" maxLength={80} value={prefs.query} placeholder="e.g. nurse, electrician, data analyst" autoComplete="off"
      onChange={(event) => set({ query: event.target.value })} />
  </div>;
  const fields = <fieldset className="pw-block" key="fields">
    <legend>Browse a field</legend>
    <div className="choice-chips">
      {FIELDS.map((item) => <button key={item} type="button" className={field === item ? "selected" : ""} aria-pressed={field === item}
        onClick={() => set({ field: field === item ? null : item })}>{item}</button>)}
    </div>
  </fieldset>;
  const surveyPrompt = <div className="pw-block pw-survey-prompt" key="survey">
    <p>{survey ? "Your survey answers are shaping this list. You can retake it whenever your interests change." : "Not sure where to look? The career survey asks what you enjoy and turns it into fields to explore."}</p>
    <button type="button" className="text-button" onClick={onOpenSurvey}>{survey ? "Review my survey" : "Take the career survey →"}</button>
  </div>;
  const lead = prefs.mode === "know" ? [search, fields, surveyPrompt] : prefs.mode === "idea" ? [fields, search, surveyPrompt] : [surveyPrompt, fields, search];

  return <main id="main" className="quest-page pw-page">
    <div className="quest-heading-row">
      <div><p className="kicker">Step 2 · Destination</p><h1>Choose your destination.</h1>
        <p className="pw-lede">The career you pick becomes the summit. Next you’ll see the trails that lead to it, with time and cost.</p></div>
      <PathwayProgress current="destination" />
    </div>

    <div className="pw-destination">
      <aside className="pw-panel pw-controls" aria-label="Narrow your list">
        <fieldset className="pw-block">
          <legend>How sure are you?</legend>
          <div className="pw-toggle">
            {MODES.map((item) => <button key={item.id} type="button" aria-pressed={prefs.mode === item.id}
              className={prefs.mode === item.id ? "selected" : ""} onClick={() => set({ mode: item.id })}>{item.label}</button>)}
          </div>
          <p className="pw-hint">{mode.lead} This only changes what comes first. Everything stays available.</p>
        </fieldset>
        {lead}
        <div className="pw-block">
          <label htmlFor="pw-salary">Pay I’m aiming for <span>Optional</span></label>
          <div className="pw-money-input"><span aria-hidden="true">$</span>
            <input id="pw-salary" inputMode="numeric" autoComplete="off" value={prefs.salary} placeholder="e.g. 80,000" aria-describedby="pw-salary-help"
              aria-invalid={salaryInvalid || undefined}
              onChange={(event) => set({ salary: event.target.value })} onBlur={() => set({ salary: formatSalaryInput(prefs.salary) })} /></div>
          <small id="pw-salary-help">{salaryInvalid ? "Enter a yearly amount, like 80,000." : "A yearly amount. We’ll show where it sits in each job’s pay range."}</small>
        </div>
        <fieldset className="pw-block">
          <legend>Most schooling I’d do <span>Optional</span></legend>
          <div className="choice-chips">
            <button type="button" className={maxEducation === null ? "selected" : ""} aria-pressed={maxEducation === null} onClick={() => set({ maxEducation: null })}>No limit</button>
            {SCHOOLING.map((item) => <button key={item.level} type="button" className={maxEducation === item.level ? "selected" : ""} aria-pressed={maxEducation === item.level}
              onClick={() => set({ maxEducation: item.level })}>{item.label}</button>)}
          </div>
        </fieldset>
        <fieldset className="pw-block">
          <legend>What matters most <span>{prefs.priorities.length} of 3</span></legend>
          <div className="choice-chips">
            {PRIORITIES.map((item) => <button key={item} type="button" className={prefs.priorities.includes(item) ? "selected" : ""} aria-pressed={prefs.priorities.includes(item)}
              onClick={() => togglePriority(item)}>{item}</button>)}
          </div>
          <small>Used later for the advisor’s take and your roadmap.</small>
        </fieldset>
        {profile.approval_status === "approved" && <RememberMe checked={remember} onChange={onRemember} />}
      </aside>

      <section className="pw-results" aria-labelledby="pw-results-title" aria-busy={load.status === "loading"}>
        <div className="pw-results-head">
          <h2 id="pw-results-title">{field ? `${field} careers` : query ? `Careers matching “${query}”` : "Careers to consider"}</h2>
          <p role="status">{load.status === "loading" ? "Looking up careers…" : load.status === "ready" ? `${results.length} ${results.length === 1 ? "career" : "careers"}` : ""}</p>
        </div>
        {load.status === "unavailable" && <DataNotBuilt />}
        {load.status === "error" && <div className="pw-state" role="alert"><p>We couldn’t load careers just now. Check that the backend is running, then change a filter to try again.</p></div>}
        {load.data && load.data.generic && <p className="pw-generic">{load.data.note || "This is a general list until you add to your character or take the survey."}</p>}
        {load.data && !load.data.generic && load.data.note && <p className="pw-note">{load.data.note}</p>}
        {load.status === "loading" && !load.data && <p className="pw-state">Looking up careers…</p>}
        {load.status === "ready" && results.length === 0 && <div className="pw-state">
          <p><strong>Nothing matched those choices.</strong> Try a more common job title, clear the field, or raise the schooling limit.</p>
          <button type="button" className="text-button" onClick={() => set({ query: "", field: null, maxEducation: null })}>Clear search and filters</button>
        </div>}
        {results.length > 0 && <ul className="pw-career-grid">
          {results.map((card) => <CareerCard key={card.soc} card={card} selected={chosen?.soc === card.soc} onSelect={() => setSelected(card)} />)}
        </ul>}
        {load.data && <p className="pw-source">Pay is the national figure for everyone in the job, not a starting salary and not a promise. {load.data.source.attribution}</p>}
      </section>
    </div>

    <div className="quest-footer">
      <button className="text-button" type="button" onClick={onBack}>{backLabel}</button>
      <button className="primary-button" type="button" disabled={!chosen} onClick={() => { if (chosen) onContinue(chosen); }}>
        {chosen ? `See the trails to ${chosen.title} →` : "Choose a career to continue"}
      </button>
    </div>
  </main>;
}
