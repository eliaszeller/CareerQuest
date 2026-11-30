// Work in progress on the pathways screens: what the student has typed and picked but not yet
// saved to a plan. The app keeps it in sessionStorage so a reload does not lose it (see
// src/session.ts). The readers here turn whatever was stored back into values the screens can trust.
import type { AdvisorPreference, Course, CourseAdvice, EducationLevel, Field } from "./contract";
import { attempt, EDUCATION_LEVELS, isKey, isRecord, readCourse, readCourseAdvice } from "./guards";
import { FIELDS, MAX_COURSES, PRIORITIES, suggestTerm } from "./model";

export type DirectionMode = "know" | "idea" | "unsure";
/** The destination screen's inputs. */
export type DestinationPrefs = {
  mode: DirectionMode;
  query: string;
  field: Field | null;
  salary: string;
  maxEducation: EducationLevel | null;
  /** Only what the student picked. Nothing is chosen for them. */
  priorities: string[];
  /** The career selected on the list but not yet continued with. */
  picked: string | null;
};

export function defaultPrefs(field: Field | null = null): DestinationPrefs {
  return { mode: "idea", query: "", field, salary: "", maxEducation: null, priorities: [], picked: null };
}

/** The working state of one check-in. Held by the app so the advisor sheet can print it. */
export type CheckinSession = {
  term: string;
  text: string;
  courses: Course[];
  completed: string;
  loadCredits: number;
  advice: CourseAdvice | null;
  /** The list exactly as it was sent for advice, so verdicts keep their course names. */
  advisedCourses: Course[];
};

export function emptySession(now: Date = new Date()): CheckinSession {
  return { term: suggestTerm(now), text: "", courses: [], completed: "", loadCredits: 15, advice: null, advisedCourses: [] };
}

const MODES: Record<DirectionMode, true> = { know: true, idea: true, unsure: true };
export const PREFERENCES: Record<AdvisorPreference, string> = { balanced: "Balanced", easiest: "Easiest pace", cheapest: "Lowest cost", fastest: "Fastest" };

function textOr(value: unknown, max: number, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

export function readPrefs(value: unknown): DestinationPrefs {
  const prefs = defaultPrefs();
  if (!isRecord(value)) return prefs;
  if (isKey(MODES, value.mode)) prefs.mode = value.mode;
  prefs.query = textOr(value.query, 80);
  prefs.field = FIELDS.find((field) => field === value.field) ?? null;
  prefs.salary = textOr(value.salary, 40);
  prefs.maxEducation = isKey(EDUCATION_LEVELS, value.maxEducation) ? value.maxEducation : null;
  const chosen = Array.isArray(value.priorities) ? value.priorities : [];
  prefs.priorities = PRIORITIES.filter((item) => chosen.includes(item)).slice(0, 3);
  prefs.picked = typeof value.picked === "string" && value.picked.length <= 20 ? value.picked : null;
  return prefs;
}

export function readPreference(value: unknown): AdvisorPreference | null {
  return isKey(PREFERENCES, value) ? value : null;
}

function readCourses(value: unknown): Course[] {
  const courses: Course[] = [];
  for (const item of Array.isArray(value) ? value.slice(0, MAX_COURSES) : []) {
    const course = attempt((entry) => readCourse(entry, "course"), item);
    if (course && !courses.some((known) => known.id === course.id)) courses.push(course);
  }
  return courses;
}

export function readCheckin(value: unknown, now: Date = new Date()): CheckinSession {
  const session = emptySession(now);
  if (!isRecord(value)) return session;
  session.term = textOr(value.term, 40, session.term);
  session.text = textOr(value.text, 500_000);
  session.courses = readCourses(value.courses);
  session.completed = textOr(value.completed, 8000);
  if (typeof value.loadCredits === "number" && Number.isFinite(value.loadCredits)) session.loadCredits = value.loadCredits;
  session.advice = attempt(readCourseAdvice, value.advice);
  session.advisedCourses = session.advice ? readCourses(value.advisedCourses) : [];
  return session;
}
