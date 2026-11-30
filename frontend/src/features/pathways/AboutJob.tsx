import { MarketPanel } from "../careers/MarketPanel";
import { GUIDANCE_NOTE } from "../careers/Sources";
import type { AboutJob as About, DestinationCard } from "./contract";
import { educationNote, medianPay } from "./model";

type Props = {
  occupation: DestinationCard;
  about: About;
  skills: string[];
  goal: string;
  onSwitch: (card: DestinationCard) => void;
};

/** The job itself: what the work is, what people study for it, how the student's skills line up, and a parallel plan. */
export function AboutJob({ occupation, about, skills, goal, onSwitch }: Props) {
  const note = about.guidance_note.trim() || GUIDANCE_NOTE;
  return <div className="pw-about">
    <dl className="pw-summit">
      <div><dt>Typical entry</dt><dd>{educationNote(occupation)}</dd></div>
      <div><dt>Median pay</dt><dd>{medianPay(occupation.pay)}</dd></div>
      <div><dt>Outlook</dt><dd>{occupation.outlook ? occupation.outlook.label : "Not available"}</dd></div>
    </dl>
    {about.tasks.length > 0 && <section aria-labelledby="pw-about-tasks">
      <h3 id="pw-about-tasks">A typical week includes</h3>
      <ul>{about.tasks.map((task, index) => <li key={index}>{task}</li>)}</ul>
      <p className="pw-note">Task statements from O*NET, the U.S. Department of Labor’s occupation database.</p>
    </section>}
    {about.majors.length > 0 && <section aria-labelledby="pw-about-majors">
      <h3 id="pw-about-majors">Majors that commonly lead here</h3>
      <ul>{about.majors.map((major, index) => <li key={index}><strong>{major.name}</strong>{major.note ? `: ${major.note}` : ""}</li>)}</ul>
      <p className="pw-guidance">{note} Ask your school which of its majors fit.</p>
    </section>}
    <section aria-labelledby="pw-about-skills">
      <h3 id="pw-about-skills">How your skills match</h3>
      <MarketPanel role={occupation.title} skills={skills} goal={goal || undefined} />
    </section>
    {about.fallbacks.length > 0 && <section aria-labelledby="pw-about-backup">
      <h3 id="pw-about-backup">If this doesn’t work out</h3>
      <p>A parallel plan: related jobs at the same or a lower entry level. Choosing one swaps the summit. Your plan for {occupation.title}, if you have saved one, stays saved.</p>
      <ul className="pw-fallbacks">{about.fallbacks.map((card) => <li key={card.soc}>
        <div><strong>{card.title}</strong><span>{educationNote(card)} · median {medianPay(card.pay)}</span></div>
        <button type="button" className="text-button" onClick={() => onSwitch(card)}>Switch to {card.title}</button>
      </li>)}</ul>
    </section>}
  </div>;
}
