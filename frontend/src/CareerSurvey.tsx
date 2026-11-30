import { useEffect, useRef, useState } from "react";
import { predictCareer, questions, type Answers } from "./careerPredictor";

export function CareerSurvey({ onBack }: { onBack: () => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(0);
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
                    onChange={() => setAnswers({ ...answers, [question.id]: index })}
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
            <p>Explore your highest-scoring fields first. The fit scores reflect your interests, self-rated skills, and preferences using fixed rules. Equal scores indicate an equal match.</p>
            <ul className="career-matches">
              {result.matches.map(({ name, examples, score }) => (
                <li key={name}>
                  <strong>{name}</strong><span>{score}/100 fit</span>
                  <p>{examples}</p>
                </li>
              ))}
            </ul>
            <div className="career-survey-actions">
              <button className="back-button" type="button" onClick={() => setStep(0)}>Review answers</button>
              <button className="primary-button" type="button" onClick={() => { setAnswers({}); setStep(0); }}>Retake questionnaire</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
