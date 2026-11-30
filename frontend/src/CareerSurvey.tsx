import { useEffect, useRef } from "react";
import { predictCareer, questions, type Answers, type CareerMatch } from "./careerPredictor";

export type SurveyState = { answers: Answers; step: number };

export function CareerSurvey({ state, onChange, onBack, onStartQuest }: {
  state: SurveyState;
  onChange: (state: SurveyState) => void;
  onBack: () => void;
  onStartQuest: (match: CareerMatch) => void;
}) {
  const { answers, step } = state;
  const setStep = (nextStep: number) => onChange({ answers, step: nextStep });
  const heading = useRef<HTMLHeadingElement>(null);
  const question = questions[step];
  const result = question ? null : predictCareer(answers);

  useEffect(() => {
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, [step]);

  return (
    <main id="main" className="onboarding-page">
      <button className="back-button" type="button" onClick={onBack}>← Back to options</button>
      <section className="career-survey" aria-labelledby="career-survey-heading">
        <h1 id="career-survey-heading" ref={heading} tabIndex={-1}>
          {question ? "Career path questionnaire" : "Your career matches"}
        </h1>
        {question && (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (answers[question.id] !== undefined) setStep(step + 1);
          }}>
            <p>{question.section} · Question {step + 1} of {questions.length}</p>
            <progress aria-label="Questions answered" max={questions.length} value={Object.keys(answers).length} />
            <fieldset key={question.id}>
              <legend>{question.prompt}</legend>
              {question.options.map((option, index) => (
                <label key={option}>
                  <input
                    type="radio"
                    name={question.id}
                    checked={answers[question.id] === index}
                    onChange={() => onChange({ step, answers: { ...answers, [question.id]: index } })}
                  />
                  {option}
                </label>
              ))}
            </fieldset>
            <div className="career-survey-actions">
              {step > 0 && <button className="back-button" type="button" onClick={() => setStep(step - 1)}>← Previous question</button>}
              <button className="primary-button" type="submit" disabled={answers[question.id] === undefined}>
                {step + 1 === questions.length ? "See my matches" : "Next question"}
              </button>
            </div>
          </form>
        )}
        {result && (
          <>
            <p><strong>Personality preferences</strong> · {result.type ?? result.preferences}</p>
            <p>{result.groups.join(" / ")}{result.type ? "" : " · × marks a split preference"}</p>
            <p><strong>Location preferences</strong> · {result.location.join(" · ") || "No preference"}</p>
            <p>Explore your highest-scoring fields first. The fit scores reflect your interests, self-rated skills, and preferences using fixed rules. Equal scores indicate an equal match. Select a field to start your quest.</p>
            <ul className="career-matches">
              {result.matches.map((match) => (
                <li key={match.name}>
                  <button type="button" aria-label={`Start a quest in ${match.name}`} onClick={() => onStartQuest(match)}>
                    <strong>{match.name}</strong><span>{match.score}/100 fit</span>
                    <span className="career-match-roles">{match.roles.join(", ")}</span>
                    <span className="career-match-action">Start quest →</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="career-survey-actions">
              <button className="back-button" type="button" onClick={() => setStep(0)}>Review answers</button>
              <button className="primary-button" type="button" onClick={() => onChange({ answers: {}, step: 0 })}>Retake questionnaire</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
