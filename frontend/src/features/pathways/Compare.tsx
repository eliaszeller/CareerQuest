import type { DestinationCard, StudyOption, TrailsRequest } from "./contract";
import { useCompare } from "./hooks";
import { compareRows, SHORTLIST_MAX, standardTrail, type CompareColumn } from "./model";
import { RatingBadge } from "./parts";

type Props = {
  /** Up to three careers, as O*NET codes. */
  shortlist: string[];
  /** Cards already on screen, so a column has its title and pay before its trails arrive. */
  known: DestinationCard[];
  /** The career the student's saved plan is for, when compare was opened from "I'm having doubts". */
  pinned: { soc: string; title: string } | null;
  /** Everything about the student that prices a trail, except the career. */
  base: Omit<TrailsRequest, "soc" | "target_salary">;
  study: StudyOption;
  pricedFor: string;
  onRemove: (soc: string) => void;
  onChoose: (card: { soc: string; title: string }) => void;
  /** Leave things as they are and go back to the saved plan. */
  onKeep: () => void;
};

/** Up to three careers side by side, built in the browser from their cards and one /trails call each. */
export function Compare({ shortlist, known, pinned, base, study, pricedFor, onRemove, onChoose, onKeep }: Props) {
  const compared = useCompare(shortlist, base);
  const pinnedSoc = pinned?.soc ?? null;
  const columns = shortlist.map((soc) => {
    const load = compared.bySoc[soc];
    const card = load.data?.occupation ?? known.find((item) => item.soc === soc) ?? null;
    const trail = load.data ? standardTrail(load.data.trails) : null;
    return { soc, load, card, trail };
  });
  const rows = compareRows(columns.map(({ card, trail }): CompareColumn => ({ card, trail })), study);
  const offStandard = columns.some((column) => column.trail && column.trail.rating !== "blue");

  return <section className="pw-panel pw-compare-panel" aria-labelledby="pw-compare-title">
    <div className="pw-panel-head">
      <h2 id="pw-compare-title" tabIndex={-1}>Compare</h2>
      <span>{shortlist.length} of {SHORTLIST_MAX} careers</span>
    </div>
    {shortlist.length === 1 && <p className="pw-hint">Add one or two more careers with “Compare” on their cards to see them side by side.</p>}
    <div className="pw-compare-scroll" role="region" aria-labelledby="pw-compare-title" tabIndex={0}>
      <table className="pw-compare">
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">What is compared</span></th>
            {columns.map((column) => <th scope="col" key={column.soc}>
              <span className="pw-compare-title">{column.card ? column.card.title : pinned && column.soc === pinned.soc ? pinned.title : column.load.status === "failed" ? "Couldn’t load" : "Loading…"}</span>
              {column.soc === pinnedSoc && <span className="pw-tag">Your current plan</span>}
              {column.trail && <span className="pw-compare-trail"><RatingBadge rating={column.trail.rating} compact /> trail</span>}
            </th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => <tr key={row.id}>
            <th scope="row">{row.label}</th>
            {row.cells.map((cell, index) => <td key={columns[index].soc}>
              {columns[index].load.status === "failed" && cell.text === "…" ? <span className="pw-compare-missing">Not loaded</span> : cell.text}
              {cell.note && <small>{cell.note}</small>}
            </td>)}
          </tr>)}
          <tr>
            <th scope="row"><span className="visually-hidden">Actions</span></th>
            {columns.map((column) => {
              const title = column.card?.title ?? "this career";
              return <td key={column.soc}>
                <div className="pw-compare-actions">
                  {column.load.status === "failed" && <button type="button" className="pw-link" onClick={() => compared.retry(column.soc)}>Try again<span className="visually-hidden"> to load {title}</span></button>}
                  {column.soc === pinnedSoc
                    ? <button type="button" className="text-button" onClick={onKeep}>Keep my plan</button>
                    : column.card && <button type="button" className="text-button" onClick={() => { if (column.card) onChoose({ soc: column.soc, title: column.card.title }); }}>Open trails<span className="visually-hidden"> for {title}</span></button>}
                  {column.soc !== pinnedSoc && <button type="button" className="pw-link" onClick={() => onRemove(column.soc)}>Remove<span className="visually-hidden"> {title} from compare</span></button>}
                </div>
              </td>;
            })}
          </tr>
        </tbody>
      </table>
    </div>
    <p className="pw-note">Years and tuition are for the standard (blue) trail to each job{offStandard ? ", or the least demanding trail where a job has no blue one" : ""}, priced for: {pricedFor}. Tuition is the published sticker price before financial aid. Pay is the national median for everyone in the job, not a starting salary.</p>
  </section>;
}
