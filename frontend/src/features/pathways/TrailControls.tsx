import { useEffect, useState } from "react";
import type { Grade, LifeStage, Living, StudyOption } from "./contract";
import { clampCredits, clampYears, CREDITS_MAX, CREDITS_PER_YEAR, creditsFromYears, formatMoney, LIVING_OPTIONS, STUDY_OPTIONS, TUITION_MAX, yearsFromCredits } from "./model";

export type ProgressChoice = { years: number; credits: number | null };

type Props = {
  id: string;
  lifeStage: LifeStage;
  grade: Grade | null;
  onGrade: (grade: Grade) => void;
  years: number;
  /** Credits completed, when the student gave them. Years are then derived from this. */
  credits: number | null;
  onProgress: (choice: ProgressChoice) => void;
  study: StudyOption;
  /** The study options this career's trails have prices for. Empty until they load. */
  offered: ReadonlySet<StudyOption>;
  onStudy: (study: StudyOption) => void;
  living: Living;
  onLiving: (living: Living) => void;
  customTuition: number | null;
  onCustomTuition: (tuition: number | null) => void;
};

const GRADES: readonly Grade[] = [9, 10, 11, 12];

/** A whole-dollar yearly tuition, or null when the box is blank or not an amount we can price. */
function readTuition(text: string): number | null {
  const cleaned = text.normalize("NFKC").trim().replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d+)?$/.test(cleaned)) return null;
  const value = Math.round(Number(cleaned));
  return value <= TUITION_MAX ? value : null;
}

/** Everything that changes how the trails are priced. Opened from the "Priced for … · Change" line. */
export function TrailControls(props: Props) {
  const { id, lifeStage, grade, years, credits, study, offered, living, customTuition } = props;
  const [creditText, setCreditText] = useState(credits === null ? "" : String(credits));
  const [tuitionText, setTuitionText] = useState(customTuition === null ? "" : customTuition.toLocaleString("en-US"));
  // Another screen (the check-in) can change the credits too.
  useEffect(() => { setCreditText((current) => credits === null ? "" : Number(current) === credits ? current : String(credits)); }, [credits]);
  const typeCredits = (text: string) => {
    setCreditText(text);
    if (!text.trim()) { props.onProgress({ years, credits: null }); return; }
    if (!/^\d{1,3}$/.test(text.trim())) return;
    const value = clampCredits(Number(text));
    props.onProgress({ years: yearsFromCredits(value), credits: value });
  };
  const step = (change: number) => {
    const next = clampYears(years + change);
    setCreditText("");
    props.onProgress({ years: next, credits: null });
  };
  const typeTuition = (text: string) => {
    setTuitionText(text);
    props.onCustomTuition(text.trim() ? readTuition(text) : null);
  };
  const tuitionProblem = tuitionText.trim() !== "" && readTuition(tuitionText) === null;
  const creditProblem = creditText.trim() !== "" && !/^\d{1,3}$/.test(creditText.trim());

  return <section className="pw-panel pw-trail-controls" id={id} aria-label="What the prices are based on">
    {lifeStage === "high_school"
      ? <fieldset className="pw-block">
        <legend>Your grade</legend>
        <div className="choice-chips">
          {GRADES.map((item) => <button key={item} type="button" className={grade === item ? "selected" : ""} aria-pressed={grade === item} onClick={() => props.onGrade(item)}>Grade {item}</button>)}
        </div>
        <small>The trails start after high school. Your grade times the steps on your plan.</small>
      </fieldset>
      : <fieldset className="pw-block pw-done">
        <legend>College finished so far</legend>
        <div className="pw-done-row">
          <div>
            <label htmlFor="pw-credits">Credits completed</label>
            <input id="pw-credits" inputMode="numeric" autoComplete="off" maxLength={3} value={creditText} placeholder={`about ${creditsFromYears(years)}`}
              aria-describedby="pw-done-help" aria-invalid={creditProblem || undefined} onChange={(event) => typeCredits(event.target.value)} />
          </div>
          <span className="pw-done-or" aria-hidden="true">or</span>
          <div className="pw-stepper">
            <span id="pw-years-label">Years completed</span>
            <div role="group" aria-labelledby="pw-years-label">
              <button type="button" aria-label="One year fewer" disabled={years <= 0} onClick={() => step(-1)}>−</button>
              <output aria-live="polite">{years}</output>
              <button type="button" aria-label="One year more" disabled={years >= 8} onClick={() => step(1)}>+</button>
            </div>
          </div>
        </div>
        <small id="pw-done-help" className={creditProblem ? "pw-field-problem" : undefined}>{creditProblem
          ? `Credits should be a whole number from 0 to ${CREDITS_MAX}. We’re still using ${years} ${years === 1 ? "year" : "years"}.`
          : `Use whichever you know. Credits count as years at ${CREDITS_PER_YEAR} a year, and finished years come off the trails. 4 years or more means a bachelor’s is done.`}</small>
      </fieldset>}

    <fieldset className="pw-block pw-study">
      <legend>Where you study</legend>
      <div className="pw-study-options">
        {STUDY_OPTIONS.map((option) => {
          const unavailable = option.id === "my_school" ? !offered.has("my_school") : offered.size > 0 && !offered.has(option.id);
          return <label key={option.id} className={study === option.id ? "selected" : ""}>
            <input type="radio" name="pw-study" value={option.id} checked={study === option.id} disabled={unavailable} onChange={() => props.onStudy(option.id)} />
            <span><strong>{option.label}</strong><small>{option.id === "my_school" && customTuition !== null ? `${formatMoney(customTuition)} a year` : option.hint}</small></span>
          </label>;
        })}
      </div>
      <div className="pw-my-school">
        <label htmlFor="pw-tuition">My school’s yearly tuition <span>Optional</span></label>
        <div className="pw-money-input"><span aria-hidden="true">$</span>
          <input id="pw-tuition" inputMode="numeric" autoComplete="off" maxLength={9} value={tuitionText} placeholder="e.g. 9,500" aria-describedby="pw-tuition-help"
            aria-invalid={tuitionProblem || undefined} onChange={(event) => typeTuition(event.target.value)} /></div>
        <small id="pw-tuition-help" className={tuitionProblem ? "pw-field-problem" : undefined}>{tuitionProblem
          ? `Enter one year’s tuition and fees as a number up to ${formatMoney(TUITION_MAX)}. We haven’t used this amount.`
          : "One year of tuition and fees at your school, before aid. It adds a “My school” price to every trail."}</small>
      </div>
    </fieldset>

    <fieldset className="pw-block pw-living">
      <legend>Where you live while you study</legend>
      <div className="pw-study-options pw-living-options">
        {LIVING_OPTIONS.map((option) => <label key={option.id} className={living === option.id ? "selected" : ""}>
          <input type="radio" name="pw-living" value={option.id} checked={living === option.id} onChange={() => props.onLiving(option.id)} />
          <span><strong>{option.label}</strong><small>{option.hint}</small></span>
        </label>)}
      </div>
    </fieldset>
    <p className="pw-note">These change the price and length of each trail, never its rating. Prices are published sticker prices before financial aid.</p>
  </section>;
}
