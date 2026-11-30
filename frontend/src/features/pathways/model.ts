// Pure helpers for the pathways screens: labels, money and time formatting, repricing a trail
// under a study option, the pay ladder geometry, and the adapters that keep the roadmap working.
import type { CharacterProfile } from "../character/model";
import type { SurveyResult } from "../survey/contract";
import type {
  Course, CourseAdvice, DestinationCard, EducationLevel, Field, Money, Pay, Rating, Stage, StudyOption,
  Trail, TrailCost, Verdict, Years,
} from "./contract";
import type { SavedCheckin } from "./storage";

export const FIELDS: readonly Field[] = ["Healthcare", "Business", "Education", "Technology", "Engineering", "Science", "Trades", "Law", "Arts", "Political", "Military"];
export const PRIORITIES = ["Stability", "Flexibility", "Creativity", "Advancement", "Income", "Social impact", "Work-life fit", "Learning"] as const;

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
];

/** Colour is never the only signal: every rating has a shape, a name and a plain description. */
export const RATINGS: Record<Rating, { symbol: string; shape: string; label: string; pace: string; color: string }> = {
  green: { symbol: "●", shape: "circle", label: "Green circle", pace: "The gentlest way in: a lighter load or a smaller first step. Easier to combine with a job. Usually takes longer.", color: "#1d7a46" },
  blue: { symbol: "■", shape: "square", label: "Blue square", pace: "The standard full-time route.", color: "#285aaf" },
  black: { symbol: "◆", shape: "diamond", label: "Black diamond", pace: "Accelerated or competitive entry. Faster, with less slack.", color: "#1b1b1f" },
};

export const VERDICTS: Record<Verdict, { label: string; symbol: string; hint: string }> = {
  required: { label: "Required", symbol: "✓", hint: "You told us your program requires it." },
  priority: { label: "Priority", symbol: "▲", hint: "Builds something this career leans on." },
  good: { label: "Good fit", symbol: "●", hint: "Useful, though less central." },
  optional: { label: "Optional", symbol: "○", hint: "Take it if you want it or your program needs it." },
};

export const STAGE_KINDS: Record<Stage["kind"], string> = {
  school: "School", training: "Training", work: "Work", exam: "Exam", licence: "Licence",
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

/** Living costs of zero mean "living at home, not counted", never "free". */
export function livingCounted(cost: TrailCost): boolean {
  return cost.living.high > 0;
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
    total: !charged && !counted ? "No school costs counted" : counted ? formatMoneyRange(totalCost(cost)) : `${formatMoneyRange(cost.tuition)} plus living costs`,
    estimate: cost.estimate && (charged || counted),
    label: cost.label,
    note: cost.note ?? null,
  };
}

/** The first study option this set of trails has prices for, preferring the one already chosen. */
export function availableStudy(trails: Trail[], preferred: StudyOption): StudyOption {
  const offered = new Set(trails.flatMap((trail) => trail.costs.map((cost) => cost.study)));
  if (offered.has(preferred) || !offered.size) return preferred;
  return STUDY_OPTIONS.find((option) => offered.has(option.id))?.id ?? preferred;
}

export function defaultYearsCompleted(lifeStage: CharacterProfile["life_stage"]): number {
  return lifeStage === "graduate_or_professional" ? 4 : 0;
}

export function clampYears(value: number): number {
  return Math.min(8, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
}

export function clampLoad(value: number): number {
  return Math.min(24, Math.max(3, Math.round(Number.isFinite(value) ? value : 15)));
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

// ---------- roadmap adapters ----------

export type QuestPlan = { goal: string; role: string; priorities: string[]; horizon: string; budget: string };
export type PathChoice = { id: string; label: string };

function horizonFor(years: Years | null): string {
  if (!years) return "3–5 yrs";
  if (years.high <= 0.5) return "6 mo";
  if (years.high <= 2) return "1–2 yrs";
  if (years.high <= 5) return "3–5 yrs";
  return "5+ yrs";
}

/** The plan the roadmap and simulation already understand, built from a destination and a trail. */
export function toQuestPlan(title: string, trail: Trail | null, study: StudyOption, targetSalary: number | undefined, priorities: string[]): QuestPlan {
  const cost = trail ? costFor(trail, study) : null;
  return {
    goal: targetSalary ? "Reach a pay goal" : "Enter a career",
    role: title,
    priorities,
    horizon: horizonFor(trail ? trail.years_to_start : null),
    budget: cost ? `${formatMoneyRange(cost.tuition)} tuition` : "Not sure",
  };
}

export function toPathChoice(trailId: Rating, trail: Trail | null): PathChoice {
  return { id: trailId, label: trail ? trail.name : `${RATINGS[trailId].label} trail` };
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

export function toSavedCheckin(term: string, loadCredits: number, courses: Course[], advice: CourseAdvice, now: Date = new Date()): SavedCheckin {
  const name = (id: string) => { const course = courses.find((item) => item.id === id); return course ? courseName(course) : null; };
  const picks: SavedCheckin["picks"] = [];
  for (const pick of advice.picks) {
    const title = name(pick.id);
    if (title) picks.push({ title, verdict: pick.verdict });
  }
  const schedule = advice.schedule.ids.map(name).filter((title): title is string => title !== null);
  return { term: term.trim().replace(/\s+/g, " "), saved_at: now.toISOString(), load_credits: loadCredits, picks, schedule };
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
  const lines = [`Last time (${previous.term}${formatSavedDate(previous.saved_at) ? `, saved ${formatSavedDate(previous.saved_at)}` : ""}) you planned ${previous.schedule.length} ${previous.schedule.length === 1 ? "course" : "courses"} at about ${previous.load_credits} credits.`];
  if (previous.schedule.length) {
    const done = new Set(completed.map((item) => item.toLowerCase()));
    const finished = previous.schedule.filter((title) => done.has(title.toLowerCase()));
    lines.push(finished.length
      ? `${finished.length} of those ${finished.length === 1 ? "is" : "are"} now in your completed list.`
      : "If you finished any of them, add them to your completed courses so this term’s advice builds on them.");
  }
  return lines;
}

/** The short label a card shows for entry education, with a flag when it is only an estimate. */
export function educationNote(card: DestinationCard): string {
  return card.education.source === "job_zone" ? `${card.education.label} (estimate)` : card.education.label;
}
