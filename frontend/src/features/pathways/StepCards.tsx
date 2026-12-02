import { useState } from "react";
import johnHead from "../../assets/john-head-shut.png";
import type { Milestone, MilestoneKind } from "./contract";
import { MILESTONE_KINDS } from "./model";

type Props = {
  /** Used in each tick box's id, so two lists on one page never clash. */
  idPrefix: string;
  milestones: Milestone[];
  done: readonly string[];
  onToggle: (id: string) => void;
  /** Milestones set out at the last check-in and still open: marked "from last time". */
  carried?: readonly string[];
  /** Every milestone id on the trail, in order: each card says where its step sits in the whole route. */
  route?: readonly string[];
};

/** Each kind of step gets its own card colour, so a hand of cards reads at a glance. */
const SUIT: Record<MilestoneKind, string> = {
  class: "suit-class", exam: "suit-exam", application: "suit-application", licence: "suit-licence",
  experience: "suit-experience", money: "suit-money", backup: "suit-backup",
};

/**
 * The next steps as a hand of John Business cards, dealt face down. Turning a card over shows
 * the step: what it is, when, and what it involves, with its tick box. A ticked card leaves the
 * hand and the next step is dealt in its place, face down.
 */
export function StepCards({ idPrefix, milestones, done, onToggle, carried = [], route }: Props) {
  const total = route?.length ?? milestones.length;
  const [turned, setTurned] = useState<readonly string[]>([]);
  // Focus follows the card: to its tick box when turned up, back to the card when turned down.
  const turn = (id: string, faceUp: boolean) => {
    setTurned((current) => faceUp ? [...current, id] : current.filter((item) => item !== id));
    window.setTimeout(() => document.getElementById(faceUp ? `${idPrefix}-${id}` : `${idPrefix}-${id}-back`)?.focus({ preventScroll: true }), 0);
  };

  return <ol className="jb-hand">
    {milestones.map((item, index) => {
      const faceUp = turned.includes(item.id);
      const ticked = done.includes(item.id);
      const kind = MILESTONE_KINDS[item.kind];
      const inputId = `${idPrefix}-${item.id}`;
      const fromLastTime = carried.includes(item.id) && !ticked;
      const position = route ? route.indexOf(item.id) + 1 || index + 1 : index + 1;
      const stepOf = `Step ${position} of ${total}`;
      return <li key={item.id} className={`jb-card ${SUIT[item.kind]}${faceUp ? " face-up" : ""}`}>
        <div className="jb-card-inner">
          {/* The back: John Business, and the button that turns the card over. */}
          <button type="button" id={`${inputId}-back`} className="jb-card-back" aria-expanded={faceUp} tabIndex={faceUp ? -1 : 0}
            onClick={() => turn(item.id, true)} aria-label={`Turn over ${stepOf}: ${kind.label}${fromLastTime ? ", from last time" : ""}`}>
            <span className="jb-back-badge"><img src={johnHead} alt="" draggable={false} /></span>
            <span className="jb-back-name">John Business</span>
            <span className="jb-back-step">{stepOf}</span>
            <span className="jb-back-route" aria-hidden="true"><span style={{ width: `${(position / total) * 100}%` }} /></span>
            {fromLastTime && <span className="jb-back-tag">Carried over</span>}
            <span className="jb-back-hint" aria-hidden="true">Tap to turn over</span>
          </button>

          {/* The front: the step itself. */}
          <div className="jb-card-front">
            <div className="jb-front-top"><span className="jb-front-kind"><span aria-hidden="true">{kind.symbol}</span> {kind.label}</span><span className="jb-front-no">{stepOf}</span></div>
            <div className="jb-front-art" aria-hidden="true"><span>{kind.symbol}</span></div>
            <label htmlFor={inputId} className="jb-front-title">{item.label}</label>
            {item.detail && <p className="jb-front-detail">{item.detail}</p>}
            <dl className="jb-front-stats">
              {item.timing && <div><dt>When</dt><dd>{item.timing}</dd></div>}
              {fromLastTime && <div><dt>Note</dt><dd><span className="pw-tag">From last time</span></dd></div>}
            </dl>
            <div className="jb-front-actions">
              <span className="jb-front-tick"><input id={inputId} type="checkbox" checked={ticked} tabIndex={faceUp ? 0 : -1} onChange={() => onToggle(item.id)} /> <span aria-hidden="true">Done</span></span>
              <button type="button" className="jb-front-flip" tabIndex={faceUp ? 0 : -1} onClick={() => turn(item.id, false)}>Turn back</button>
            </div>
          </div>
        </div>
      </li>;
    })}
  </ol>;
}
