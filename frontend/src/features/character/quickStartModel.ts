// The quick start: three answers become a character the rest of the app can use. It goes through
// the same approval call as the full builder, so there is only one kind of confirmed character.
import type { Grade } from "../pathways/contract";
import type { CharacterEntry, CharacterProfile, LifeStage } from "./model";

/** What the student has typed into the quick start so far. Kept through a reload. */
export type QuickDraft = {
  name: string;
  stage: LifeStage | null;
  grade: Grade | null;
  /** College years already finished: 0 for a first-year student, 3 for a senior. */
  collegeYear: number | null;
  /** Credits completed, as typed. Blank when the student does not know. */
  credits: string;
  interests: string;
};

export function emptyQuickDraft(): QuickDraft {
  return { name: "", stage: null, grade: null, collegeYear: null, credits: "", interests: "" };
}

export const GRADES: readonly Grade[] = [9, 10, 11, 12];
export const COLLEGE_YEARS: ReadonlyArray<{ years: number; label: string }> = [
  { years: 0, label: "First year" },
  { years: 1, label: "Sophomore" },
  { years: 2, label: "Junior" },
  { years: 3, label: "Senior" },
];
export const STAGE_CHOICES: ReadonlyArray<{ id: LifeStage; label: string; hint: string }> = [
  { id: "high_school", label: "High school", hint: "Grades 9 to 12" },
  { id: "college", label: "College", hint: "Working on an associate or bachelor’s degree" },
  { id: "graduate_or_professional", label: "Graduate or professional school", hint: "In one now, or applying to one" },
  { id: "workforce", label: "Working", hint: "Not in school right now" },
];

const MAX_INTERESTS = 12;
const TITLE_MAX = 160;

/** "biology, helping people; fixing bikes" → one piece per interest, in the student's own words. */
export function splitInterests(text: string): string[] {
  const seen = new Set<string>();
  const pieces: string[] = [];
  for (const raw of text.split(/[,;\n]+/)) {
    const piece = raw.trim().replace(/\s+/g, " ");
    if (!piece || seen.has(piece.toLowerCase())) continue;
    seen.add(piece.toLowerCase());
    pieces.push(piece);
    if (pieces.length >= MAX_INTERESTS) break;
  }
  return pieces;
}

/** Credits typed into the quick start, or null when the box is blank or not a sensible number. */
export function readCredits(text: string): number | null {
  const cleaned = text.trim();
  if (!/^\d{1,3}(\.\d+)?$/.test(cleaned)) return null;
  const value = Math.round(Number(cleaned));
  return value >= 0 && value <= 240 ? value : null;
}

/** What still needs an answer before the quick start can finish, in words. Empty when it is ready. */
export function quickStartIssues(draft: QuickDraft): string[] {
  const issues: string[] = [];
  if (!draft.name.trim()) issues.push("Add a name. A first name or a nickname is enough.");
  if (!draft.stage) issues.push("Choose where you are right now.");
  if (draft.stage === "high_school" && draft.grade === null) issues.push("Choose your grade.");
  if (draft.stage === "college" && draft.collegeYear === null) issues.push("Choose your year in college.");
  if (draft.stage === "college" && draft.credits.trim() && readCredits(draft.credits) === null) issues.push("Credits completed should be a number from 0 to 240, or leave it blank.");
  return issues;
}

/** A random id for a new entry, in the UUID form the character API requires. */
function newId(): string {
  return crypto.randomUUID();
}

/**
 * The character the quick start produces, still a draft: POST /characters/approve confirms it.
 * The free text becomes confirmed interest entries, so it is part of the profile text used to rank
 * careers. Anything already in the character (from the full builder) is kept, except interests the
 * student typed by hand, which this answer replaces.
 */
export function quickStartProfile(base: CharacterProfile, draft: QuickDraft, makeId: () => string = newId): CharacterProfile {
  const kept = base.entries.filter((entry) => !(entry.category === "interests" && entry.source === "manual"));
  const interests: CharacterEntry[] = splitInterests(draft.interests).slice(0, Math.max(0, 200 - kept.length)).map((piece) => ({
    id: makeId(), category: "interests", title: piece.length > TITLE_MAX ? `${piece.slice(0, TITLE_MAX - 1)}…` : piece,
    details: piece.length > TITLE_MAX ? piece.slice(0, 2000) : "", source: "manual", status: "confirmed", evidence: null,
  }));
  return { ...base, name: draft.name.trim().slice(0, 80), life_stage: draft.stage, entries: [...kept, ...interests], approval_status: "draft" };
}

/** The interests already in a character, as the quick start would show them in its text box. */
export function interestsText(profile: CharacterProfile): string {
  return profile.entries.filter((entry) => entry.category === "interests" && entry.source === "manual").map((entry) => entry.details || entry.title).join(", ");
}

/** The grade, years and credits the rest of the app should use after the quick start. */
export function quickStartProgress(draft: QuickDraft): { grade: Grade | null; years: number | null; credits: number | null } {
  if (draft.stage === "high_school") return { grade: draft.grade, years: 0, credits: null };
  if (draft.stage === "college") {
    const credits = readCredits(draft.credits);
    return { grade: null, years: credits !== null ? Math.min(8, Math.floor(credits / 30)) : draft.collegeYear, credits };
  }
  // Graduate school and work: the trail map starts from its own default and the student can change it there.
  return { grade: null, years: null, credits: null };
}
