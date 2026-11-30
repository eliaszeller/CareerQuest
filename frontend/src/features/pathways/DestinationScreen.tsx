import { useEffect, useMemo } from "react";
import { stages, type CharacterProfile } from "../character/model";
import type { SurveyResult } from "../survey/contract";
import { loadDestinations } from "./api";
import { Compare } from "./Compare";
import type { DestinationCard, DestinationsRequest, StudyOption, TrailsRequest } from "./contract";
import type { DestinationPrefs } from "./drafts";
import { useDebounced, useLoad, useSlow } from "./hooks";
import {
  buildProfileText, educationNote, FIELDS, formatSalaryInput, medianPay, parseSalary, paySource,
  profileSkills, salaryProblem, SCHOOLING, SHORTLIST_MAX, surveyScores, toggleShortlist,
} from "./model";
import { Fold, PathwayProgress, Problem, RememberMe } from "./parts";
import "./pathways.css";

export { defaultPrefs, type DestinationPrefs } from "./drafts";

type Props = {
  profile: CharacterProfile;
  survey: SurveyResult | null;
  prefs: DestinationPrefs;
  onPrefs: (prefs: DestinationPrefs) => void;
  /** The career already continued with, shown as chosen until the student picks another. */
  selectedSoc: string | null;
  /** Careers being compared, as O*NET codes. Up to three. */
  shortlist: string[];
  onShortlist: (shortlist: string[]) => void;
  /** Set when the student came here with doubts about a saved plan: that career stays in the compare table. */
  pinned: { soc: string; title: string } | null;
  compareBase: Omit<TrailsRequest, "soc" | "target_salary">;
  study: StudyOption;
  pricedFor: string;
  remember: boolean;
  onRemember: (remember: boolean) => void;
  backLabel: string;
  onBack: () => void;
  onOpenSurvey: () => void;
  onAddMore: () => void;
  onContinue: (card: { soc: string; title: string }) => void;
  onKeepPlan: () => void;
};

type CardProps = { card: DestinationCard; selected: boolean; compared: boolean; compareFull: boolean; onSelect: () => void; onCompare: () => void };

function CareerCard({ card, selected, compared, compareFull, onSelect, onCompare }: CardProps) {
  const source = paySource(card.pay);
  return <li>
    <article className={selected ? "pw-career selected" : "pw-career"}>
      <h3>{card.title}</h3>
      {card.over_limit && <p className="pw-over-limit"><span aria-hidden="true">▲</span> Over your schooling limit. It needs: {card.education.label}.</p>}
      <p className="pw-career-summary">{card.summary}</p>
      <dl className="pw-career-facts">
        <div><dt>Typical entry</dt><dd>{educationNote(card)}</dd></div>
        <div><dt>Median pay{source ? ` · ${source}` : ""}</dt><dd>{medianPay(card.pay)}</dd></div>
        <div><dt>Outlook</dt><dd>{card.outlook ? card.outlook.label : "Not available"}</dd></div>
      </dl>
      {card.fit.reasons.length > 0 && <ul className="pw-chips">
        {card.fit.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
      </ul>}
      {card.salary_check && <p className={`pw-salary-note pw-salary-${card.salary_check.status}`}>{card.salary_check.note}</p>}
      <div className="pw-career-actions">
        <button type="button" className="pw-choose" aria-pressed={selected} onClick={onSelect}>{selected ? `✓ Chosen: ${card.title}` : `Choose ${card.title}`}</button>
        <button type="button" className="pw-compare-toggle" aria-pressed={compared} disabled={compareFull && !compared} onClick={onCompare}
          aria-label={`Compare ${card.title}`}>{compared ? "✓ Comparing" : "+ Compare"}</button>
      </div>
    </article>
  </li>;
}

export function DestinationScreen(props: Props) {
  const { profile, survey, prefs, onPrefs, selectedSoc, shortlist, onShortlist, pinned, remember, onRemember, backLabel, onBack, onOpenSurvey, onContinue } = props;
  const typed = useDebounced(prefs.query.trim(), 350);
  // The server ignores a one-letter search, so we don't send one or call the list "matching" it.
  const query = typed.length >= 2 ? typed : "";
  const targetSalary = useDebounced(parseSalary(prefs.salary), 350);
  const profileText = useMemo(() => buildProfileText(profile), [profile]);
  const skillKey = useMemo(() => profileSkills(profile).join("|"), [profile]);
  const scoreKey = useMemo(() => JSON.stringify(surveyScores(survey) ?? null), [survey]);
  const { field, maxEducation } = prefs;

  const request: DestinationsRequest = { skills: skillKey ? skillKey.split("|") : [], limit: 12 };
  if (query) request.query = query;
  if (field) request.field = field;
  if (profileText) request.profile_text = profileText;
  const scores = JSON.parse(scoreKey) as Record<string, number> | null;
  if (scores) request.survey_scores = scores;
  if (targetSalary !== undefined) request.target_salary = targetSalary;
  if (maxEducation) request.max_education = maxEducation;
  const load = useLoad(JSON.stringify(request), (signal) => loadDestinations(request, signal));
  const slow = useSlow(load.status === "loading");

  const results = load.data?.results ?? [];
  // A selection lasts only while its card is still on the list.
  const pickedSoc = prefs.picked ?? selectedSoc;
  const chosen = results.find((card) => card.soc === pickedSoc) ?? null;
  const set = (patch: Partial<DestinationPrefs>) => onPrefs({ ...prefs, ...patch });
  // Wait for a pause in typing before saying an amount is wrong.
  const settledSalary = useDebounced(prefs.salary, 600);
  const salaryNote = settledSalary === prefs.salary ? salaryProblem(prefs.salary) : null;
  const narrowed = [typed ? "check the spelling or try a more common job title" : "", field ? "clear the field" : "", maxEducation ? "raise the schooling limit" : ""].filter(Boolean);

  // The career a doubting student already has a plan for is always in the table, first.
  const compared = pinned && !shortlist.includes(pinned.soc) ? [pinned.soc, ...shortlist].slice(0, SHORTLIST_MAX) : shortlist;
  const pinnedSoc = pinned?.soc ?? null;
  useEffect(() => {
    if (!pinnedSoc) return;
    const heading = document.getElementById("pw-compare-title");
    if (heading && typeof heading.scrollIntoView === "function") heading.scrollIntoView({ block: "center" });
  }, [pinnedSoc]);
  const toggleCompare = (soc: string) => { if (soc !== pinnedSoc) onShortlist(toggleShortlist(compared, soc)); };
  const stage = profile.life_stage ? stages[profile.life_stage] : "";

  return <main id="main" className="quest-page pw-page">
    <div className="quest-heading-row">
      <div><p className="kicker">Step 1 · Destination</p><h1 tabIndex={-1}>Choose your destination.</h1>
        <p className="pw-lede">The job you pick becomes the summit. Next you’ll see the trails that lead to it, with their time and price.</p></div>
      <PathwayProgress current="destination" />
    </div>

    {pinned && <div className="pw-state pw-doubts" role="status">
      <h2>Having doubts is part of choosing.</h2>
      <p>Your plan for <strong>{pinned.title}</strong> is still saved, with every check-in and tick. Put it beside one or two other careers below. Nothing changes unless you choose a different one.</p>
    </div>}

    <div className="pw-destination">
      <aside className="pw-panel pw-controls" aria-label="Find careers">
        <div className="pw-block">
          <label htmlFor="pw-search">Search for a job</label>
          <input id="pw-search" type="search" maxLength={80} value={prefs.query} placeholder="e.g. nurse, electrician, data analyst" autoComplete="off"
            aria-describedby={typed.length === 1 ? "pw-search-help" : undefined} onChange={(event) => set({ query: event.target.value })} />
          {typed.length === 1 && <small id="pw-search-help">Type at least two letters to search.</small>}
        </div>
        <fieldset className="pw-block">
          <legend>Or browse a field</legend>
          <div className="choice-chips">
            {FIELDS.map((item) => <button key={item} type="button" className={field === item ? "selected" : ""} aria-pressed={field === item}
              onClick={() => set({ field: field === item ? null : item })}>{item}</button>)}
          </div>
        </fieldset>
        <div className="pw-block pw-survey-prompt">
          <p>{survey ? "Your survey answers are shaping this list. You can retake it whenever your interests change." : "No idea yet? That’s a fine place to start. The short survey asks what you enjoy and turns it into fields to explore."}</p>
          <button type="button" className="text-button" onClick={onOpenSurvey}>{survey ? "Review my survey" : "Take the career survey →"}</button>
        </div>
        {/* Open from the start when either is already in use, so a filter is never applied out of sight. */}
        <Fold id="pw-narrow" level="h3" title="Narrow the list" hint="A pay goal, the most schooling you’d do" defaultOpen={prefs.salary.trim() !== "" || maxEducation !== null}>
          <div className="pw-block">
            <label htmlFor="pw-salary">Pay I’m aiming for <span>Optional</span></label>
            <div className="pw-money-input"><span aria-hidden="true">$</span>
              <input id="pw-salary" inputMode="numeric" autoComplete="off" value={prefs.salary} placeholder="e.g. 80,000" aria-describedby="pw-salary-help"
                aria-invalid={salaryNote ? true : undefined}
                onChange={(event) => set({ salary: event.target.value })} onBlur={() => set({ salary: formatSalaryInput(prefs.salary) })} /></div>
            <small id="pw-salary-help" className={salaryNote ? "pw-field-problem" : undefined}>{salaryNote ? `${salaryNote} We haven’t used this amount.` : "A yearly amount, like 80,000 or 80k. We’ll show where it sits in each job’s pay range."}</small>
          </div>
          <fieldset className="pw-block">
            <legend>Most schooling I’d do <span>Optional</span></legend>
            <div className="choice-chips">
              <button type="button" className={maxEducation === null ? "selected" : ""} aria-pressed={maxEducation === null} onClick={() => set({ maxEducation: null })}>No limit</button>
              {SCHOOLING.map((item) => <button key={item.level} type="button" className={maxEducation === item.level ? "selected" : ""} aria-pressed={maxEducation === item.level}
                onClick={() => set({ maxEducation: item.level })}>{item.label}</button>)}
            </div>
          </fieldset>
        </Fold>
        {profile.approval_status === "approved" && <div className="pw-about-you">
          <p><strong>{profile.name}</strong>{stage ? ` · ${stage}` : ""}. The list is ranked from what you’ve told us so far.</p>
          <button type="button" className="pw-link" onClick={props.onAddMore}>Add more about me</button>
          <RememberMe checked={remember} onChange={onRemember} />
        </div>}
      </aside>

      <section className="pw-results" aria-labelledby="pw-results-title" aria-busy={load.status === "loading"}>
        <div className="pw-results-head">
          <h2 id="pw-results-title">{field ? `${field} careers` : query ? `Careers matching “${query}”` : "Careers to consider"}</h2>
          <p role="status">{load.status === "loading" ? "Looking up careers…" : load.status === "ready" ? `${results.length} ${results.length === 1 ? "career" : "careers"}` : ""}</p>
          {slow && <button type="button" className="pw-link" onClick={load.cancel}>Cancel</button>}
        </div>
        {load.error && <Problem error={load.error} doing="looking up careers" onRetry={load.retry} />}
        {load.data && load.data.generic && <p className="pw-generic">{load.data.note || "This is a general list until you tell us more or take the survey."}</p>}
        {load.data && !load.data.generic && load.data.note && <p className="pw-note">{load.data.note}</p>}
        {load.status === "loading" && !load.data && <p className="pw-state">Looking up careers…</p>}
        {load.status === "ready" && results.length === 0 && <div className="pw-state">
          <p><strong>Nothing matched those choices.</strong> {narrowed.length ? `You could ${narrowed.join(", or ")}.` : "Tell us more about yourself or take the survey to give this list something to work with."}</p>
          {narrowed.length > 0 && <button type="button" className="text-button" onClick={() => set({ query: "", field: null, maxEducation: null })}>Clear search and filters</button>}
        </div>}
        {results.length > 0 && <ul className="pw-career-grid">
          {results.map((card) => <CareerCard key={card.soc} card={card} selected={chosen?.soc === card.soc} compared={compared.includes(card.soc)}
            compareFull={compared.length >= SHORTLIST_MAX} onSelect={() => set({ picked: card.soc })} onCompare={() => toggleCompare(card.soc)} />)}
        </ul>}
        {results.length > 0 && compared.length >= SHORTLIST_MAX && <p className="pw-note">You’re comparing three careers, which is the most that fits side by side. Remove one to add another.</p>}
        {load.data && <p className="pw-source">Pay is the national figure for everyone in the job, not a starting salary and not a promise. {load.data.source.attribution}</p>}
      </section>
    </div>

    {compared.length > 0 && <Compare shortlist={compared} known={results} pinned={pinned} base={props.compareBase} study={props.study} pricedFor={props.pricedFor}
      onRemove={(soc) => onShortlist(compared.filter((item) => item !== soc))} onChoose={onContinue} onKeep={props.onKeepPlan} />}

    <div className="quest-footer">
      <button className="text-button" type="button" onClick={onBack}>{backLabel}</button>
      <button className="primary-button" type="button" disabled={!chosen} onClick={() => { if (chosen) onContinue(chosen); }}>
        {chosen ? `See the trails to ${chosen.title} →` : "Choose a career to continue"}
      </button>
    </div>
  </main>;
}
