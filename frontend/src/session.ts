// Everything the student has in progress, kept in sessionStorage so that a reload or the Back
// button never loses work: the quick-start answers, a character draft, survey answers, destination
// inputs and shortlist, trail-map controls, the check-in being written and the milestone ticks. It
// belongs to this browser tab and goes when the tab closes. Saved plans are separate
// (features/pathways/storage.ts), and so is the plan chat (features/pathways/chat.ts).
import { emptyProfile, isCharacterProfile, stages, type CharacterProfile } from "./features/character/model";
import { emptyQuickDraft, type QuickDraft } from "./features/character/quickStartModel";
import type { AdvisorPreference, Grade, Living, Rating, StudyOption } from "./features/pathways/contract";
import { defaultPrefs, emptySession, readCheckin, readPreference, readPrefs, type CheckinSession, type DestinationPrefs } from "./features/pathways/drafts";
import { isGrade, isKey, isRecord, LIVING_IDS, RATING_IDS, STUDY_IDS } from "./features/pathways/guards";
import surveyCatalog from "./features/survey/catalog.json";
import type { CareerSignal, Preference, SurveyResult } from "./features/survey/contract";
import { isRoute, type RoutePath } from "./router";

export const SESSION_KEY = "careerquest.session.v1";

/** The highest answer each survey question takes: 5 on the agree scale, the option count for an either/or. */
const SURVEY_MAX: Record<string, number> = Object.fromEntries(
  surveyCatalog.questions.map((q) => [q.id, "options" in q && Array.isArray(q.options) ? q.options.length : 5]),
);
const SURVEY_LAST_STEP = surveyCatalog.sections.length - 1;

/** Same shape as SurveyState in features/survey/Survey.tsx. */
export type SurveyDraft = { answers: Record<string, number | null>; step: number; result: SurveyResult | null };

export type SessionState = {
  /** The quick start's three answers as typed so far. */
  quick: QuickDraft;
  /** The confirmed character (from the quick start or the full builder), or an empty one. */
  profile: CharacterProfile;
  /** The full builder's working copy. The confirmed character stays in use until this one is confirmed. */
  builderDraft: CharacterProfile | null;
  builderStep: number;
  /** Where the builder's Back button, and its "use this character" button, lead. */
  builderReturn: RoutePath;
  /** "Remember me on this device" is ticked. */
  remember: boolean;
  survey: SurveyDraft;
  /** Where "Return to my journey" on the survey leads. */
  surveyReturn: RoutePath;
  /** The field picked from the survey results, shown in the banner. */
  selectedCareer: string | null;
  prefs: DestinationPrefs;
  destination: { soc: string; title: string } | null;
  study: StudyOption;
  living: Living;
  /** The student's own school's yearly tuition, when they have entered one. */
  customTuition: number | null;
  /** A high-school student's grade. */
  grade: Grade | null;
  /** Years of college completed, once the student has said. Derived from credits when those are given. */
  yearsChoice: number | null;
  /** College credits completed, when the student knows them. The single source for years when set. */
  creditsChoice: number | null;
  trailId: Rating | null;
  /** What the advisor's take should lean toward. Null until the student picks. */
  preference: AdvisorPreference | null;
  checkin: CheckinSession;
  /** Ticked milestones for the chosen career, by id. Saved with its plan. */
  milestonesDone: string[];
  /** Up to three careers being compared, as O*NET codes. Saved with the plan. */
  shortlist: string[];
  /** "I'm having doubts" was pressed: the destination screen opens on the compare table. */
  doubts: boolean;
};

export function emptySessionState(): SessionState {
  return {
    quick: emptyQuickDraft(), profile: emptyProfile(), builderDraft: null, builderStep: 0, builderReturn: "/destination", remember: false,
    survey: { answers: {}, step: 0, result: null }, surveyReturn: "/", selectedCareer: null, prefs: defaultPrefs(), destination: null,
    study: "public_in_state", living: "campus", customTuition: null, grade: null, yearsChoice: null, creditsChoice: null, trailId: null,
    preference: null, checkin: emptySession(), milestonesDone: [], shortlist: [], doubts: false,
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; }
  catch { return null; }
}

const CATEGORIES: Record<CareerSignal["category"], true> = {
  Healthcare: true, Business: true, Education: true, Military: true, Law: true, Trades: true, Political: true,
  Technology: true, Engineering: true, Science: true, Arts: true,
};
const SOC = /^\d{2}-\d{4}\.\d{2}$/;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

function readSignal(value: unknown): CareerSignal | null {
  if (!isRecord(value) || !isKey(CATEGORIES, value.category) || !isCount(value.answered_items) || !isTexts(value.reasons)) return null;
  if (value.score !== null && !isCount(value.score)) return null;
  return { category: value.category, score: value.score, answered_items: value.answered_items, reasons: value.reasons };
}
function readPreferences(value: unknown): Preference[] | null {
  if (!Array.isArray(value)) return null;
  const items: Preference[] = [];
  for (const item of value.slice(0, 40)) {
    if (!isRecord(item) || typeof item.question_id !== "string" || typeof item.text !== "string") return null;
    if (item.response !== null && !(isCount(item.response) && item.response >= 1 && item.response <= 5)) return null;
    items.push({ question_id: item.question_id, text: item.text, response: item.response });
  }
  return items;
}
function readSurveyResult(value: unknown): SurveyResult | null {
  if (!isRecord(value) || value.version !== "careerquest-survey-1.2" || !Array.isArray(value.careers)) return null;
  if (!isCount(value.answered_count) || !isCount(value.not_sure_count) || typeof value.has_direction !== "boolean") return null;
  const careers: CareerSignal[] = [];
  for (const item of value.careers.slice(0, 20)) {
    const signal = readSignal(item);
    if (!signal) return null;
    careers.push(signal);
  }
  const learning = readPreferences(value.learning);
  const location = readPreferences(value.location);
  const work_style = readPreferences(value.work_style);
  if (!careers.length || !learning || !location || !work_style) return null;
  return { version: "careerquest-survey-1.2", answered_count: value.answered_count, not_sure_count: value.not_sure_count, has_direction: value.has_direction, note: typeof value.note === "string" ? value.note : "", careers, learning, location, work_style };
}
function readSurvey(value: unknown): SurveyDraft {
  const survey: SurveyDraft = { answers: {}, step: 0, result: null };
  if (!isRecord(value) || !isRecord(value.answers)) return survey;
  for (const [id, answer] of Object.entries(value.answers).slice(0, 100)) {
    if (/^q\d{1,3}$/.test(id) && (answer === null || (isCount(answer) && answer >= 1 && answer <= (SURVEY_MAX[id] ?? 5)))) survey.answers[id] = answer;
  }
  if (isCount(value.step) && Number.isInteger(value.step) && value.step >= 0 && value.step <= SURVEY_LAST_STEP) survey.step = value.step;
  survey.result = readSurveyResult(value.result);
  return survey;
}

function readQuick(value: unknown): QuickDraft {
  const quick = emptyQuickDraft();
  if (!isRecord(value)) return quick;
  if (typeof value.name === "string") quick.name = value.name.slice(0, 80);
  if (isKey(stages, value.stage)) quick.stage = value.stage;
  if (isGrade(value.grade)) quick.grade = value.grade;
  if (isCount(value.collegeYear) && Number.isInteger(value.collegeYear) && value.collegeYear >= 0 && value.collegeYear <= 3) quick.collegeYear = value.collegeYear;
  if (typeof value.credits === "string") quick.credits = value.credits.slice(0, 5);
  if (typeof value.interests === "string") quick.interests = value.interests.slice(0, 600);
  return quick;
}

/** Turn a stored value back into session state. Anything missing or odd falls back to its default. */
export function parseSession(value: unknown): SessionState | null {
  if (!isRecord(value)) return null;
  const state = emptySessionState();
  state.quick = readQuick(value.quick);
  if (isCharacterProfile(value.profile)) {
    // Before the builder had its own working copy, an unconfirmed profile was the draft.
    if (value.profile.approval_status === "approved") state.profile = value.profile;
    else state.builderDraft = value.profile;
  }
  if (isCharacterProfile(value.builderDraft) && value.builderDraft.approval_status === "draft") state.builderDraft = value.builderDraft;
  if (isRoute(value.builderReturn) && (value.builderReturn === "/destination" || value.builderReturn === "/plan" || value.builderReturn === "/")) state.builderReturn = value.builderReturn;
  if (isCount(value.builderStep) && Number.isInteger(value.builderStep) && value.builderStep >= 0 && value.builderStep <= 3) state.builderStep = value.builderStep;
  state.remember = value.remember === true;
  state.survey = readSurvey(value.survey);
  if (isRoute(value.surveyReturn) && value.surveyReturn !== "/survey") state.surveyReturn = value.surveyReturn;
  if (typeof value.selectedCareer === "string" && value.selectedCareer.length <= 40) state.selectedCareer = value.selectedCareer;
  state.prefs = readPrefs(value.prefs);
  const destination = value.destination;
  if (isRecord(destination) && typeof destination.soc === "string" && destination.soc.trim() && destination.soc.length <= 20
    && typeof destination.title === "string" && destination.title.trim() && destination.title.length <= 200) {
    state.destination = { soc: destination.soc, title: destination.title };
  }
  if (isKey(STUDY_IDS, value.study)) state.study = value.study;
  if (isKey(LIVING_IDS, value.living)) state.living = value.living;
  if (isCount(value.customTuition) && value.customTuition >= 0 && value.customTuition <= 200_000) state.customTuition = Math.round(value.customTuition);
  // "My school" only means something with the tuition that prices it.
  if (state.study === "my_school" && state.customTuition === null) state.study = "public_in_state";
  if (isGrade(value.grade)) state.grade = value.grade;
  if (isCount(value.yearsChoice) && Number.isInteger(value.yearsChoice) && value.yearsChoice >= 0 && value.yearsChoice <= 8) state.yearsChoice = value.yearsChoice;
  if (isCount(value.creditsChoice) && value.creditsChoice >= 0 && value.creditsChoice <= 240) {
    state.creditsChoice = Math.round(value.creditsChoice);
    state.yearsChoice = Math.min(8, Math.floor(state.creditsChoice / 30));
  }
  if (Array.isArray(value.shortlist)) {
    state.shortlist = [...new Set(value.shortlist.filter((item): item is string => typeof item === "string" && SOC.test(item)))].slice(0, 3);
  }
  // A trail, a check-in and milestone ticks only mean something for a chosen career.
  if (!state.destination) return state;
  state.doubts = value.doubts === true;
  if (isKey(RATING_IDS, value.trailId)) state.trailId = value.trailId;
  state.preference = readPreference(value.preference);
  state.checkin = readCheckin(value.checkin);
  if (Array.isArray(value.milestonesDone)) {
    state.milestonesDone = [...new Set(value.milestonesDone.filter((item): item is string => typeof item === "string" && item.trim().length > 0 && item.length <= 80))].slice(0, 200);
  }
  return state;
}

/** What this tab had in progress, or null when there is nothing (or storage is blocked). */
export function readSession(storage: StorageLike | null = defaultStorage()): SessionState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    return raw ? parseSession(JSON.parse(raw)) : null;
  } catch { return null; }
}

/** False when the browser would not keep it (blocked or full). The app carries on in memory. */
export function writeSession(state: SessionState, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(SESSION_KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

export function clearSession(storage: StorageLike | null = defaultStorage()): void {
  try { storage?.removeItem(SESSION_KEY); }
  catch { /* nothing to clear */ }
}
