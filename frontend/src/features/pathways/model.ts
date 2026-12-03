// Pure helpers for the pathways screens: labels, money and time formatting, repricing a trail
// under a study option, the pay ladder geometry, credit progress, milestones and the compare table.
import type { CharacterProfile } from "../character/model";
import type { SurveyResult } from "../survey/contract";
import type {
  Ask, Course, CourseAdvice, DestinationCard, EducationLevel, Field, Grade, LifeStage, Living, LoadUnit, Milestone, MilestoneKind,
  Money, Pay, Rating, Stage, StudyOption, Trail, TrailCost, Verdict, Years,
} from "./contract";
import type { SavedCheckin } from "./storage";

export const FIELDS: readonly Field[] = ["Healthcare", "Business", "Education", "Technology", "Engineering", "Science", "Trades", "Law", "Arts", "Political", "Military"];

export const SCHOOLING: ReadonlyArray<{ level: EducationLevel; label: string }> = [
  { level: "high_school", label: "High school" },
  { level: "certificate", label: "Certificate" },
  { level: "associate", label: "Associate (about 2 yrs)" },
  { level: "bachelors", label: "Bachelor’s (about 4 yrs)" },
  { level: "masters", label: "Master’s" },
  { level: "doctoral_professional", label: "Doctoral or professional" },
];

export const STUDY_OPTIONS: ReadonlyArray<{ id: StudyOption; label: string; hint: string }> = [
  { id: "community_college_start", label: "Start at a community college", hint: "Then transfer to finish" },
  { id: "public_in_state", label: "In-state public", hint: "A public college in your state" },
  { id: "public_out_of_state", label: "Out-of-state public", hint: "A public college in another state" },
  { id: "private_nonprofit", label: "Private", hint: "A private nonprofit college" },
  { id: "my_school", label: "My school", hint: "Priced at the yearly tuition you enter" },
];

export const LIVING_OPTIONS: ReadonlyArray<{ id: Living; label: string; hint: string }> = [
  { id: "campus", label: "On campus", hint: "Average room and board is counted" },
  { id: "home", label: "At home", hint: "Living costs are left out, not free" },
];
/** The most yearly tuition the API accepts for "my school" (MAX_TUITION in the backend schema). */
export const TUITION_MAX = 200_000;

/** Colour is never the only signal: every rating has a shape, a name and a plain description. */
export const RATINGS: Record<Rating, { symbol: string; shape: string; label: string; short: string; pace: string; color: string }> = {
  green: { symbol: "●", shape: "circle", label: "Green circle", short: "gentlest pace", pace: "The gentlest way in: a lighter load or a smaller first step. Easier to combine with a job. Usually takes longer.", color: "#1d7a46" },
  blue: { symbol: "■", shape: "square", label: "Blue square", short: "standard full-time", pace: "The standard full-time route.", color: "#285aaf" },
  black: { symbol: "◆", shape: "diamond", label: "Black diamond", short: "accelerated or competitive", pace: "Accelerated or competitive entry. Faster, with less slack.", color: "#1b1b1f" },
};

export const VERDICTS: Record<Verdict, { label: string; symbol: string; hint: string }> = {
  required: { label: "Required", symbol: "✓", hint: "You told us your program requires it." },
  priority: { label: "Priority", symbol: "▲", hint: "Builds something this career leans on." },
  good: { label: "Good fit", symbol: "●", hint: "Useful, though less central." },
  optional: { label: "Optional", symbol: "○", hint: "Take it if you want it or your program needs it." },
};

export const STAGE_KINDS: Record<Stage["kind"], string> = {
  school: "School", training: "Training", work: "Work", exam: "Exam", licence: "Licence", application: "Application",
};
/** A symbol in front of the stage kinds that are a gate rather than a stretch of time. */
export const STAGE_SYMBOLS: Partial<Record<Stage["kind"], string>> = { exam: "✎", licence: "★", application: "✉" };

/** Milestone kinds, each with a symbol and a name so the kind never depends on colour. */
export const MILESTONE_KINDS: Record<MilestoneKind, { label: string; symbol: string }> = {
  class: { label: "Classes", symbol: "▤" },
  exam: { label: "Exam", symbol: "✎" },
  application: { label: "Application", symbol: "✉" },
  licence: { label: "Licence", symbol: "★" },
  experience: { label: "Try it first", symbol: "◈" },
  money: { label: "Money", symbol: "$" },
  backup: { label: "Backup plan", symbol: "↺" },
};

// ---------- money and time ----------

export function formatMoney(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

/** "$16,600" when exact, "$16,600–$47,800" when a range. */
export function formatMoneyRange(money: Money): string {
  return money.low === money.high ? formatMoney(money.low) : `${formatMoney(money.low)}–${formatMoney(money.high)}`;
}

/** Pay in thousands: 86070 → "$86K". */
export function formatK(value: number): string {
  return `$${Math.round(value / 1000).toLocaleString("en-US")}K`;
}

function trimNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** One length of time: months under a year ("3 months"), years otherwise ("4.25 years"). */
function span(value: number): string {
  if (value < 1) {
    const months = Math.max(1, Math.round(value * 12));
    return `${months} ${months === 1 ? "month" : "months"}`;
  }
  return `${trimNumber(value)} ${value === 1 ? "year" : "years"}`;
}

/** "4 years", "6 months", "3–3.5 years", "up to 3 months", "6 months–2 years". */
export function formatYears(years: Years): string {
  if (years.high <= 0) return "no extra time";
  if (years.low === years.high) return span(years.low);
  if (years.low <= 0) return `up to ${span(years.high)}`;
  if (years.low >= 1) return `${trimNumber(years.low)}–${trimNumber(years.high)} years`;
  return `${span(years.low)}–${span(years.high)}`;
}

/** When the first paycheck in the field arrives: "Right away", "Within 6 months", "In about 4 years". */
export function formatStart(years: Years): string {
  if (years.high <= 0) return "Right away";
  if (years.low <= 0) return `Within ${span(years.high)}`;
  return `In about ${formatYears(years)}`;
}

/** The yearly pay range the API accepts a target in, narrowed to amounts that make sense as a salary. */
export const SALARY_MIN = 1_000;
export const SALARY_MAX = 2_000_000;

/** The amount typed, whatever its size ("80k", "$80,000", "80000", "-5"), or null when it is not a number. */
function readAmount(text: string): number | null {
  const cleaned = text.normalize("NFKC").trim().toLowerCase().replace(/[$,\s]/g, "");
  const match = /^(-?)(\d+(?:\.\d+)?)(k?)$/.exec(cleaned);
  if (!match) return null;
  const value = Number(match[2]) * (match[3] ? 1000 : 1) * (match[1] ? -1 : 1);
  return Number.isFinite(value) ? Math.round(value) : null;
}

/** A yearly pay target we can send, or undefined for anything else. See salaryProblem for the reason. */
export function parseSalary(text: string): number | undefined {
  const value = readAmount(text);
  return value !== null && value >= SALARY_MIN && value <= SALARY_MAX ? value : undefined;
}

/** Why the typed pay target will not be used, in words for the student. Null when it is blank or fine. */
export function salaryProblem(text: string): string | null {
  if (!text.trim()) return null;
  const value = readAmount(text);
  if (value === null) return "Use numbers only, like 80,000 or 80k.";
  if (value < 0) return "A pay goal can’t be negative. Enter a yearly amount, like 80,000.";
  if (value === 0) return "Enter an amount above zero, like 80,000, or leave this blank.";
  if (value > SALARY_MAX) return `We can check goals up to ${formatMoney(SALARY_MAX)} a year.`;
  if (value >= SALARY_MIN) return null;
  return value <= 200
    ? `This is a yearly amount. ${formatMoney(value)} an hour, full time, is about ${formatMoney(value * 2080)} a year.`
    : `That’s under ${formatMoney(SALARY_MIN)} a year. Enter a yearly amount, like 80,000.`;
}

export function formatSalaryInput(text: string): string {
  const value = parseSalary(text);
  return value === undefined ? text.trim() : value.toLocaleString("en-US");
}

// ---------- pay ----------

const PAY_KEYS = ["p10", "p25", "median", "p75", "p90"] as const;
export type PayKey = (typeof PAY_KEYS)[number];
const PAY_LABELS: Record<PayKey, string> = {
  p10: "Lowest tenth", p25: "Lower quarter", median: "Middle (median)", p75: "Upper quarter", p90: "Top tenth",
};

/** BLS caps very high wages. A capped figure is a floor, so it reads "at least $239K". */
export function formatPayValue(value: number, capped: boolean): string {
  return capped ? `at least ${formatK(value)}` : formatK(value);
}

/** The headline pay for a card: the median, or a clear "not available". */
export function medianPay(pay: Pay | null): string {
  if (!pay || typeof pay.median !== "number") return "Pay not available";
  return formatPayValue(pay.median, pay.top_coded && isCapped(pay, pay.median));
}

export function paySource(pay: Pay | null): string {
  if (!pay) return "";
  const year = pay.year ? ` ${pay.year}` : "";
  return pay.source === "bls" ? `BLS${year}, national` : `Job postings${year}`;
}

function payValues(pay: Pay): Array<{ key: PayKey; value: number }> {
  const values: Array<{ key: PayKey; value: number }> = [];
  for (const key of PAY_KEYS) {
    const value = pay[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) values.push({ key, value });
  }
  return values;
}

/** With top-coding, the capped figures are the ones sitting at the highest reported value. */
function isCapped(pay: Pay, value: number): boolean {
  const values = payValues(pay).map((item) => item.value);
  return pay.top_coded && values.length > 0 && value >= Math.max(...values);
}

export type LadderPoint = { key: PayKey; label: string; value: number; text: string; position: number; capped: boolean };
export type PayLadder = {
  points: LadderPoint[];
  /** True when there are at least two different figures, so a bar can be drawn. */
  drawable: boolean;
  target: { value: number; position: number; outside: "below" | "above" | null } | null;
  topCoded: boolean;
};

/** Positions (0–100) along a bar that runs from the lowest to the highest reported figure. */
export function payLadder(pay: Pay | null, targetSalary?: number): PayLadder {
  const values = pay ? payValues(pay) : [];
  if (!pay || !values.length) return { points: [], drawable: false, target: null, topCoded: false };
  const low = Math.min(...values.map((item) => item.value));
  const high = Math.max(...values.map((item) => item.value));
  const span = high - low;
  const place = (value: number) => span > 0 ? Math.round(((value - low) / span) * 1000) / 10 : 50;
  const points = values.map(({ key, value }) => {
    const capped = pay.top_coded && value >= high;
    return { key, label: PAY_LABELS[key], value, text: formatPayValue(value, capped), position: place(value), capped };
  });
  let target: PayLadder["target"] = null;
  if (typeof targetSalary === "number" && targetSalary > 0) {
    const outside = targetSalary < low ? "below" : targetSalary > high ? "above" : null;
    target = { value: targetSalary, position: Math.min(100, Math.max(0, place(targetSalary))), outside };
  }
  return { points, drawable: span > 0 && points.length >= 2, target, topCoded: pay.top_coded };
}

// ---------- trail costs ----------

export function costFor(trail: Trail, study: StudyOption): TrailCost | null {
  return trail.costs.find((cost) => cost.study === study) ?? null;
}

/** False when living costs were left out (living at home, working, or no school stage). Never "free". */
export function livingCounted(cost: TrailCost): boolean {
  return cost.living_counted;
}

export function totalCost(cost: TrailCost): Money {
  return { low: cost.tuition.low + cost.living.low, high: cost.tuition.high + cost.living.high };
}

export type CostView = { tuition: string; living: string; total: string; estimate: boolean; label: string; note: string | null };

/** Everything a card shows about cost under one study option, or null when the trail has no figure for it. */
export function costView(trail: Trail, study: StudyOption): CostView | null {
  const cost = costFor(trail, study);
  if (!cost) return null;
  const counted = livingCounted(cost);
  // A route with no school stage (an apprenticeship, or a degree already finished) comes back as
  // 0/0. That means "nothing was counted", so it must not read as a "$0" price.
  const charged = cost.tuition.high > 0;
  return {
    tuition: charged ? formatMoneyRange(cost.tuition) : "None counted",
    living: counted ? formatMoneyRange(cost.living) : "Not counted",
    total: !charged && !counted ? "No school costs counted" : counted ? formatMoneyRange(totalCost(cost)) : `${formatMoneyRange(cost.tuition)}, living costs not counted`,
    estimate: cost.estimate && (charged || counted),
    label: cost.label,
    note: cost.note ?? null,
  };
}

/** The first study option this set of trails has prices for, preferring the one already chosen. */
export function availableStudy(trails: Trail[], preferred: StudyOption): StudyOption {
  const offered = new Set(trails.flatMap((trail) => trail.costs.map((cost) => cost.study)));
  if (offered.has(preferred) || !offered.size) return preferred;
  // In-state public is the starting assumption everywhere else, so it is the fallback here too.
  return offered.has("public_in_state") ? "public_in_state" : STUDY_OPTIONS.find((option) => offered.has(option.id))?.id ?? preferred;
}

export function defaultYearsCompleted(lifeStage: CharacterProfile["life_stage"]): number {
  return lifeStage === "graduate_or_professional" ? 4 : 0;
}

export function clampYears(value: number): number {
  return Math.min(8, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
}

/** What a term's load is counted in, and its limits: credits at college, classes at high school. */
export const LOAD_LIMITS: Record<LoadUnit, { min: number; max: number; usual: number }> = {
  credits: { min: 3, max: 24, usual: 15 },
  classes: { min: 1, max: 10, usual: 6 },
};

export function loadUnitFor(lifeStage: LifeStage): LoadUnit {
  return lifeStage === "high_school" ? "classes" : "credits";
}

export function clampLoad(value: number, unit: LoadUnit = "credits"): number {
  const { min, max, usual } = LOAD_LIMITS[unit];
  return Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : usual)));
}

/** "15 credits", "1 class". */
export function formatLoad(value: number, unit: LoadUnit): string {
  return `${value} ${unit === "classes" ? (value === 1 ? "class" : "classes") : value === 1 ? "credit" : "credits"}`;
}

// ---------- how far along ----------

/** A full-time year of college, in credits. Years completed are derived from credits at this rate. */
export const CREDITS_PER_YEAR = 30;
export const CREDITS_MAX = 240;

export function clampCredits(value: number): number {
  return Math.min(CREDITS_MAX, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
}

/** Whole years finished: 59 credits is one year, 60 is two. */
export function yearsFromCredits(credits: number): number {
  return clampYears(Math.floor(clampCredits(credits) / CREDITS_PER_YEAR));
}

export function creditsFromYears(years: number): number {
  return clampYears(years) * CREDITS_PER_YEAR;
}

export type CreditProgress = {
  completed: number;
  total: number;
  remaining: number;
  /** 0–100, whole numbers. */
  percent: number;
  /** Terms still needed at the student's own usual load. Null when no load is given. */
  termsLeft: number | null;
  /** Terms still needed at the load the trail assumes. Null when the trail states none. */
  termsAtTrailPace: number | null;
  /** The student's usual load against the trail's: null when either is unknown or nothing is left. */
  pace: "on_pace" | "ahead" | "behind" | null;
};

/**
 * Progress through a trail's credits, from what the student says they have finished. Null when
 * the trail has no credit total (an apprenticeship, a job-first route) or nothing was entered.
 */
export function creditProgress(completed: number | null, total: number | null, perTerm: number | null, usualLoad: number | null): CreditProgress | null {
  if (completed === null || total === null || !Number.isFinite(completed) || !Number.isFinite(total) || total <= 0) return null;
  const done = Math.min(total, Math.max(0, completed));
  const remaining = total - done;
  const terms = (load: number | null) => load !== null && Number.isFinite(load) && load > 0 ? Math.ceil(remaining / load) : null;
  const comparable = remaining > 0 && perTerm !== null && perTerm > 0 && usualLoad !== null && usualLoad > 0;
  return {
    completed: done, total, remaining, percent: Math.floor((done / total) * 100),
    termsLeft: terms(usualLoad), termsAtTrailPace: terms(perTerm),
    pace: !comparable ? null : usualLoad === perTerm ? "on_pace" : usualLoad > perTerm ? "ahead" : "behind",
  };
}

/** The progress line in words. Exact only as far as the inputs are: `estimated` adds "about". */
export function progressSentences(progress: CreditProgress, usualLoad: number, perTerm: number | null, estimated: boolean): string[] {
  const about = estimated ? "About " : "";
  const lines = [`${about}${progress.percent}% of this trail’s ${progress.total} credits done: ${progress.completed} finished, ${progress.remaining} to go.`];
  if (progress.remaining === 0) return [`${about}${progress.total} of ${progress.total} credits done. Confirm with your advisor that every requirement is met.`];
  if (progress.termsLeft !== null) lines.push(`At your usual ${usualLoad} credits a term, that is ${about.toLowerCase()}${progress.termsLeft} more ${progress.termsLeft === 1 ? "term" : "terms"}.`);
  if (progress.pace === "on_pace" && perTerm !== null) lines.push(`On pace: this trail assumes ${perTerm} credits a term, which is your usual load.`);
  if (progress.pace === "ahead" && perTerm !== null) lines.push(`Ahead of pace: this trail assumes ${perTerm} credits a term and you usually take ${usualLoad}.`);
  if (progress.pace === "behind" && perTerm !== null && progress.termsAtTrailPace !== null && progress.termsLeft !== null) {
    const extra = progress.termsLeft - progress.termsAtTrailPace;
    lines.push(`Not on pace: this trail assumes ${perTerm} credits a term and you usually take ${usualLoad}${extra > 0 ? `, which adds ${extra} ${extra === 1 ? "term" : "terms"}` : ""}.`);
  }
  return lines;
}

// ---------- milestones ----------

/** The first `count` milestones not yet ticked, in the trail's own order. */
export function nextMilestones(milestones: Milestone[], done: readonly string[], count = 3): Milestone[] {
  return milestones.filter((item) => !done.includes(item.id)).slice(0, count);
}

/** Tick or untick one milestone. Ticks are kept by id, so they survive a reload and a re-priced trail. */
export function toggleMilestone(done: readonly string[], id: string): string[] {
  return done.includes(id) ? done.filter((item) => item !== id) : [...done, id];
}

/** How many of this trail's milestones are ticked. Ticks for another trail's milestones are not counted. */
export function milestonesDone(milestones: Milestone[], done: readonly string[]): number {
  return milestones.filter((item) => done.includes(item.id)).length;
}

/** Of the things set out at the last check-in (`todo`), the ones on this trail still not ticked. */
export function carriedOver(milestones: Milestone[], done: readonly string[], todo: readonly string[] | undefined): Milestone[] {
  if (!todo || !todo.length) return [];
  return milestones.filter((item) => todo.includes(item.id) && !done.includes(item.id));
}

// ---------- trails in order ----------

const RATING_ORDER: readonly Rating[] = ["green", "blue", "black"];

/** Least demanding first (effort_rank), then green, blue, black within a shared rank. */
export function orderTrails(trails: Trail[]): Trail[] {
  return [...trails].sort((a, b) => a.effort_rank - b.effort_rank || RATING_ORDER.indexOf(a.rating) - RATING_ORDER.indexOf(b.rating));
}

/** Where a trail sits among the ones shown with it, in words. Null when they all ask the same. */
export function effortLabel(trail: Trail, trails: Trail[]): string | null {
  const ranks = trails.map((item) => item.effort_rank);
  const low = Math.min(...ranks);
  const high = Math.max(...ranks);
  if (trails.length < 2 || low === high) return null;
  const shared = ranks.filter((rank) => rank === trail.effort_rank).length > 1;
  if (trail.effort_rank === low) return shared ? "Among the least demanding of these trails" : "The least demanding of these trails";
  if (trail.effort_rank === high) return shared ? "Among the most demanding of these trails" : "The most demanding of these trails";
  return "In between on how much it asks of you";
}

/** The trail the compare table uses: blue (the standard route), else the least demanding one offered. */
export function standardTrail(trails: Trail[]): Trail | null {
  return trails.find((trail) => trail.rating === "blue") ?? orderTrails(trails)[0] ?? null;
}

// ---------- compare ----------

export const SHORTLIST_MAX = 3;

/** Add or remove a career from the shortlist. A full shortlist ignores additions. */
export function toggleShortlist(shortlist: readonly string[], soc: string): string[] {
  if (shortlist.includes(soc)) return shortlist.filter((item) => item !== soc);
  return shortlist.length >= SHORTLIST_MAX ? [...shortlist] : [...shortlist, soc];
}

/** One career in the compare table. Either part is null while it is still loading. */
export type CompareColumn = { card: DestinationCard | null; trail: Trail | null };
export type CompareCell = { text: string; note: string | null };
export type CompareRow = { id: "pay" | "entry" | "years" | "tuition" | "outlook"; label: string; cells: CompareCell[] };

/**
 * The compare table, one cell per career: pay, entry schooling, years and tuition on the standard
 * trail, and outlook. `trail` is null while a career's trails are still loading or failed to load.
 */
export function compareRows(columns: CompareColumn[], study: StudyOption): CompareRow[] {
  const cell = (text: string, note: string | null = null): CompareCell => ({ text, note });
  const waiting = cell("…");
  const fromCard = (read: (card: DestinationCard) => CompareCell) => columns.map(({ card }) => card ? read(card) : waiting);
  const fromTrail = (read: (trail: Trail) => CompareCell) => columns.map(({ trail }) => trail ? read(trail) : waiting);
  return [
    { id: "pay", label: "Median pay", cells: fromCard((card) => cell(medianPay(card.pay), paySource(card.pay) || null)) },
    { id: "entry", label: "Entry schooling", cells: fromCard((card) => cell(educationNote(card))) },
    { id: "years", label: "First paycheck in the field", cells: fromTrail((trail) => cell(formatStart(trail.years_to_start),
      trail.years_to_full_pay ? `Full pay ${formatStart(trail.years_to_full_pay).toLowerCase()}` : null)) },
    { id: "tuition", label: "Tuition and fees", cells: fromTrail((trail) => {
      const cost = costView(trail, availableStudy([trail], study));
      return cost ? cell(cost.tuition, cost.estimate ? "Estimate" : null) : cell("No figure");
    }) },
    { id: "outlook", label: "Outlook", cells: fromCard((card) => cell(card.outlook ? card.outlook.label : "Not available")) },
  ];
}

// ---------- "priced for" ----------

export type PricedFor = { study: StudyOption; living: Living; lifeStage: LifeStage; grade: Grade | null; years: number; credits: number | null; customTuition: number | null };

/** The one line above the trail cards: "in-state public, living on campus, 2 years of college done". */
export function pricedFor(choice: PricedFor): string {
  const option = STUDY_OPTIONS.find((item) => item.id === choice.study);
  const study = choice.study === "my_school" && choice.customTuition !== null ? `my school at ${formatMoney(choice.customTuition)} a year`
    : choice.study === "community_college_start" ? "starting at a community college" : (option?.label ?? "").toLowerCase();
  const living = choice.living === "home" ? "living at home" : "living on campus";
  const done = choice.lifeStage === "high_school" ? (choice.grade ? `in grade ${choice.grade}` : "no college yet")
    : choice.credits !== null ? `${choice.credits} college ${choice.credits === 1 ? "credit" : "credits"} done`
      : choice.years === 0 ? "no college finished yet" : `${choice.years} ${choice.years === 1 ? "year" : "years"} of college done`;
  return [study, living, done].filter(Boolean).join(", ");
}

// ---------- profile → request ----------

/** The goal plus confirmed entries, as plain text for the server's occupation matcher. */
export function buildProfileText(profile: CharacterProfile, limit = 4000): string {
  const lines = [profile.goal.trim()];
  for (const entry of profile.entries) {
    if (entry.status !== "confirmed") continue;
    lines.push([entry.title.trim(), entry.details.trim()].filter(Boolean).join(": "));
  }
  return lines.filter(Boolean).join("\n").slice(0, limit);
}

export function profileSkills(profile: CharacterProfile): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const entry of profile.entries) {
    const title = entry.title.trim();
    if (entry.category !== "skills" || entry.status !== "confirmed" || !title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    skills.push(title);
  }
  return skills.slice(0, 50);
}

/** Survey categories with a score. Categories the student was unsure about are left out. */
export function surveyScores(result: SurveyResult | null): Record<string, number> | undefined {
  if (!result) return undefined;
  const scores: Record<string, number> = {};
  for (const career of result.careers) if (typeof career.score === "number") scores[career.category] = career.score;
  return Object.keys(scores).length ? scores : undefined;
}

// ---------- courses and check-ins ----------

export function parseCompleted(text: string): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().slice(0, 160);
    if (!line || seen.has(line.toLowerCase())) continue;
    seen.add(line.toLowerCase());
    lines.push(line);
  }
  return lines.slice(0, 80);
}

export function nextCourseId(courses: Course[]): string {
  const used = courses.map((course) => Number(/^C(\d+)$/.exec(course.id)?.[1] ?? 0));
  return `C${Math.max(0, ...used) + 1}`;
}

export const MAX_COURSES = 40;

function codeKey(course: Course): string {
  return (course.code ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function titleKey(course: Course): string {
  return course.title.trim().replace(/\s+/g, " ").toLowerCase();
}

export type CourseMerge = {
  courses: Course[];
  added: number;
  /** Already on the list (same course code, or same title when there is no code): left as it was. */
  repeated: number;
  /** Did not fit in the MAX_COURSES rows a list can hold. */
  overLimit: number;
};

/**
 * Add newly read courses to the list. A course that is already there keeps the row the student
 * has (with any corrections and the "required" tick), so reading the same list twice adds nothing.
 */
export function addCourses(current: Course[], incoming: Course[]): CourseMerge {
  const merged = [...current];
  const codes = new Set(current.map(codeKey).filter(Boolean));
  const titles = new Set(current.map(titleKey));
  let repeated = 0;
  let overLimit = 0;
  for (const course of incoming) {
    if (!course.title.trim()) continue;
    const code = codeKey(course);
    if (code ? codes.has(code) : titles.has(titleKey(course))) { repeated += 1; continue; }
    if (merged.length >= MAX_COURSES) { overLimit += 1; continue; }
    if (code) codes.add(code);
    titles.add(titleKey(course));
    merged.push({ ...course, id: merged.some((item) => item.id === course.id) ? nextCourseId(merged) : course.id });
  }
  return { courses: merged, added: merged.length - current.length, repeated, overLimit };
}

export function mergeCourses(current: Course[], incoming: Course[]): Course[] {
  return addCourses(current, incoming).courses;
}

/**
 * The part of a pasted list that fits in one request, cut at the end of a line so no course is
 * split in half, with how much was left out. Nothing is ever cut without the screen saying so.
 */
export function fitCourseText(text: string, limit: number): { text: string; cutCharacters: number; cutLines: number } {
  if (text.length <= limit) return { text, cutCharacters: 0, cutLines: 0 };
  const lineEnd = text.lastIndexOf("\n", limit);
  const end = lineEnd > 0 ? lineEnd : limit;
  return { text: text.slice(0, end), cutCharacters: text.length - end, cutLines: text.slice(end).split("\n").filter((line) => line.trim()).length };
}

/** Rows ready to send: blank titles dropped, text trimmed, impossible credits removed. */
export function cleanCourses(courses: Course[]): Course[] {
  return courses.filter((course) => course.title.trim()).map((course) => {
    const cleaned: Course = { id: course.id, code: null, title: course.title.trim().slice(0, 119), credits: null, details: null, required: course.required };
    if (course.code?.trim()) cleaned.code = course.code.trim().slice(0, 40);
    if (typeof course.credits === "number" && course.credits >= 0 && course.credits <= 12) cleaned.credits = course.credits;
    if (course.details?.trim()) cleaned.details = course.details.trim().slice(0, 300);
    return cleaned;
  });
}

export function courseName(course: Course): string {
  return course.code?.trim() ? `${course.code.trim()} ${course.title}` : course.title;
}

/** Total credits for the given ids, or null when any of them has no credit value. */
export function creditTotal(courses: Course[], ids: string[]): number | null {
  let total = 0;
  for (const id of ids) {
    const course = courses.find((item) => item.id === id);
    if (!course || typeof course.credits !== "number") return null;
    total += course.credits;
  }
  return total;
}

/** What a saved check-in keeps: the term, the load, the verdicts, the schedule, who to ask, and the three things set out for next time. */
export function toSavedCheckin(term: string, load: number, unit: LoadUnit, courses: Course[], advice: CourseAdvice, todo: string[] = [], now: Date = new Date()): SavedCheckin {
  const name = (id: string) => { const course = courses.find((item) => item.id === id); return course ? courseName(course) : null; };
  const picks: SavedCheckin["picks"] = [];
  for (const pick of advice.picks) {
    const title = name(pick.id);
    if (title) picks.push({ title, verdict: pick.verdict });
  }
  const schedule = advice.schedule.ids.map(name).filter((title): title is string => title !== null);
  const saved: SavedCheckin = { term: term.trim().replace(/\s+/g, " "), saved_at: now.toISOString(), load_credits: load, picks, schedule };
  if (unit === "classes") saved.load_unit = unit;
  if (todo.length) saved.todo = todo.slice(0, 3);
  const ask: Ask[] = advice.ask.slice(0, 8);
  if (ask.length) saved.ask = ask;
  return saved;
}

/** A check-in with no course advice: what a working student, or one applying this year, saves. */
export function milestoneCheckin(term: string, todo: string[], now: Date = new Date()): SavedCheckin {
  const saved: SavedCheckin = { term: term.trim().replace(/\s+/g, " "), saved_at: now.toISOString(), load_credits: LOAD_LIMITS.credits.usual, picks: [], schedule: [] };
  if (todo.length) saved.todo = todo.slice(0, 3);
  return saved;
}

/** A sensible guess at the term a student is planning for, given today's date. */
export function suggestTerm(now: Date = new Date()): string {
  const month = now.getMonth();
  const year = now.getFullYear();
  if (month >= 9) return `Spring ${year + 1}`;
  if (month === 0) return `Spring ${year}`;
  return `Fall ${year}`;
}

export function formatSavedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** Plain sentences comparing the last check-in with what the student has entered now. */
export function sinceLastCheckin(previous: SavedCheckin, completed: string[]): string[] {
  const unit: LoadUnit = previous.load_unit ?? "credits";
  const lines = [`Last time (${previous.term}${formatSavedDate(previous.saved_at) ? `, saved ${formatSavedDate(previous.saved_at)}` : ""}) you planned ${previous.schedule.length} ${previous.schedule.length === 1 ? "class" : "classes"} at a usual load of ${formatLoad(previous.load_credits, unit)}.`];
  if (previous.schedule.length) {
    const done = new Set(completed.map((item) => item.toLowerCase()));
    const finished = previous.schedule.filter((title) => done.has(title.toLowerCase()));
    lines.push(finished.length
      ? `${finished.length} of those ${finished.length === 1 ? "is" : "are"} now in your completed list.`
      : "If you finished any of them, add them to your completed classes so this term’s advice builds on them.");
  }
  return lines;
}

/** The short label a card shows for entry education, with a flag when it is only an estimate. */
export function educationNote(card: DestinationCard): string {
  return card.education.source === "job_zone" ? `${card.education.label} (estimate)` : card.education.label;
}

/**
 * The advisor writes "The blue trail, Four-year degree, is the only trail…", which reads oddly when
 * the name is itself a phrase. Only that exact opening is changed: the name goes in quotes.
 */
export function quoteTrailName(text: string, trails: ReadonlyArray<Pick<Trail, "id" | "name">>): string {
  for (const trail of trails) {
    const opening = `The ${trail.id} trail, ${trail.name}, `;
    if (trail.name && text.startsWith(opening)) return `The ${trail.id} trail (“${trail.name}”) ${text.slice(opening.length)}`;
  }
  return text;
}
