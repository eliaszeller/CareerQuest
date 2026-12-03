import type { Milestone } from "./contract";
import { KindBadge } from "./parts";

type Props = {
  /** Used in each tick box's id, so two lists on one page never clash. */
  idPrefix: string;
  milestones: Milestone[];
  /** Ticked milestone ids. */
  done: readonly string[];
  onToggle: (id: string) => void;
  /** Milestones set out at the last check-in and still open: marked "from last time". */
  carried?: readonly string[];
  /** Milestones marked "doesn’t apply to me". */
  skipped?: readonly string[];
};

/** Milestones with tick boxes. A tick is saved by the milestone's id, in this browser only. */
export function MilestoneList({ idPrefix, milestones, done, onToggle, carried = [], skipped = [] }: Props) {
  return <ul className="pw-milestones">
    {milestones.map((item) => {
      const ticked = done.includes(item.id);
      const inputId = `${idPrefix}-${item.id}`;
      return <li key={item.id} className={ticked ? "pw-milestone done" : "pw-milestone"}>
        <input id={inputId} type="checkbox" checked={ticked} onChange={() => onToggle(item.id)} />
        <div>
          <label htmlFor={inputId}>{item.label}</label>
          <p className="pw-milestone-meta"><KindBadge kind={item.kind} />{item.timing && <span>{item.timing}</span>}
            {carried.includes(item.id) && !ticked && <span className="pw-tag">From last time</span>}
            {skipped.includes(item.id) && !ticked && <span className="pw-tag">Doesn’t apply to me</span>}</p>
          {item.detail && <p className="pw-milestone-detail">{item.detail}</p>}
        </div>
      </li>;
    })}
  </ul>;
}
