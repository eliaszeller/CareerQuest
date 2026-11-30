import type { ReactNode } from "react";
import { JohnToken } from "../character/RetroLandscape";
import type { Rating } from "./contract";
import { RATINGS } from "./model";

// One drawn run per rating. Green winds, blue is steady, black drops straight down.
const RUNS: Record<Rating, { d: string; marker: [number, number] }> = {
  green: { d: "M488 112C380 150 470 205 372 248S300 330 262 392", marker: [372, 248] },
  blue: { d: "M500 112C548 170 458 228 502 288S524 350 500 392", marker: [502, 288] },
  black: { d: "M512 112L596 206L648 300L724 392", marker: [648, 300] },
};

function Marker({ rating, x, y, active }: { rating: Rating; x: number; y: number; active: boolean }) {
  const color = RATINGS[rating].color;
  return <g transform={`translate(${x} ${y})`}>
    <rect x="-22" y="-22" width="44" height="44" rx="6" fill="#fff8e4" stroke="#243b4b" strokeWidth={active ? 7 : 4} />
    {rating === "green" && <circle r="12" fill={color} />}
    {rating === "blue" && <rect x="-11" y="-11" width="22" height="22" fill={color} />}
    {rating === "black" && <path d="M0-14L14 0L0 14L-14 0Z" fill={color} />}
  </g>;
}

/**
 * The ski-hill map with its legend as the caption. The drawing is decorative: everything it
 * shows is repeated as text in the caption and the trail cards.
 */
export function SkiHill({ title, ratings, selected, children }: { title: string; ratings: Rating[]; selected: Rating | null; children: ReactNode }) {
  const label = title.length > 32 ? `${title.slice(0, 31)}…` : title;
  const width = Math.max(120, label.length * 10.5 + 28);
  return <figure className="pw-hill-figure">
    <div className="pw-hill" aria-hidden="true">
      <svg viewBox="0 0 1000 430" preserveAspectRatio="xMidYMid meet">
        <rect x="-2000" width="5000" height="430" fill="#76c9f2" />
        <path d="M0 90H70V60H160V90H205V120H0ZM760 75H820V50H910V75H965V105H760Z" fill="#fff9d9" />
        <path d="M0 330L110 170L250 330ZM700 330L860 150L1000 330Z" fill="#7084b0" />
        <path d="M110 170L146 222H74ZM860 150L902 198H818Z" fill="#e6f4e8" />
        <path d="M130 400L500 62L870 400Z" fill="#f6fbff" stroke="#243b4b" strokeWidth="8" strokeLinejoin="round" />
        <path d="M500 62L870 400H650Z" fill="#d7e8f3" />
        <path d="M500 62L560 118L520 108L500 140L478 108L440 118Z" fill="#ffffff" stroke="#243b4b" strokeWidth="4" strokeLinejoin="round" />
        {ratings.map((rating) => <g key={rating}>
          <path d={RUNS[rating].d} fill="none" stroke="#243b4b" strokeWidth={selected === rating ? 26 : 18} strokeLinecap="round" strokeLinejoin="round" />
          <path d={RUNS[rating].d} fill="none" stroke={RATINGS[rating].color} strokeWidth={selected === rating ? 16 : 10} strokeLinecap="round" strokeLinejoin="round" />
          {selected === rating && <path d={RUNS[rating].d} fill="none" stroke="#fff8e4" strokeWidth="4" strokeDasharray="14 12" strokeLinecap="round" />}
        </g>)}
        <path d="M-2000 392H0L140 372L330 392L500 380L690 394L860 374L1000 392H3000V430H-2000Z" fill="#9acb55" stroke="#243b4b" strokeWidth="8" />
        {[60, 170, 840, 940].map((x, index) => <g key={x} transform={`translate(${x} ${index % 2 ? 352 : 340})`}>
          <rect x="-6" y="-4" width="12" height="40" fill="#79512e" />
          <path d="M-30 0L0-55L30 0ZM-24-24L0-70L24-24Z" fill="#18664d" stroke="#243b4b" strokeWidth="4" />
        </g>)}
        {ratings.map((rating) => <Marker key={rating} rating={rating} x={RUNS[rating].marker[0]} y={RUNS[rating].marker[1]} active={selected === rating} />)}
        <g transform="translate(500 62)">
          <rect x="-3" y="-46" width="6" height="48" fill="#243b4b" />
          <path d="M3-46H44L32-33L44-20H3Z" fill="#df5345" stroke="#243b4b" strokeWidth="4" strokeLinejoin="round" />
        </g>
        <g transform={`translate(${560} 14)`}>
          <rect width={width} height="34" rx="4" fill="#23344e" />
          <text x={width / 2} y="23" textAnchor="middle" fill="#fff8e4" fontFamily="'Courier New', monospace" fontWeight="900" fontSize="17">{label}</text>
        </g>
      </svg>
      <div className="pw-hill-player"><JohnToken /></div>
    </div>
    <figcaption>{children}</figcaption>
  </figure>;
}
