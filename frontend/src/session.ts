// Everything the student has in progress, kept in sessionStorage so that a reload or the Back
// button never loses work: the character draft, survey answers, destination inputs, trail-map
// controls, the check-in being written and the roadmap ticks. It belongs to this browser tab and
// goes when the tab closes. Saved plans are separate (features/pathways/storage.ts).
import { emptyProfile, isCharacterProfile, type CharacterProfile } from "./features/character/model";
import type { AdvisorPreference, Rating, StudyOption } from "./features/pathways/contract";
import { defaultPrefs, emptySession, readCheckin, readPreference, readPrefs, type CheckinSession, type DestinationPrefs } from "./features/pathways/drafts";
import { isKey, isRecord, RATING_IDS, STUDY_IDS } from "./features/pathways/guards";
import type { CareerSignal, Preference, SurveyResult } from "./features/survey/contract";
import { isRoute, type RoutePath } from "./router";

export const SESSION_KEY = "careerquest.session.v1";

/** Same shape as SurveyState in features/survey/Survey.tsx. */
export type SurveyDraft = { answers: Record<string, number | null>; step: number; result: SurveyResult | null };

export type SessionState = {
  profile: CharacterProfile;
  builderStep: number;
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
  /** Years of college completed, once the student has set it on the trail map. */
  yearsChoice: number | null;
  trailId: Rating | null;
  /** What the advisor's take should lean toward. Null until the student picks. */
  preference: AdvisorPreference | null;
  checkin: CheckinSession;
  /** Ticked roadmap actions, as "phase-task". */
  roadmapDone: string[];
};

export function emptySessionState(): SessionState {
  return {
    profile: emptyProfile(), builderStep: 0, remember: false, survey: { answers: {}, step: 0, result: null }, surveyReturn: "/",
    selectedCareer: null, prefs: defaultPrefs(), destination: null, study: "public_in_state", yearsChoice: null, trailId: null,
    preference: null, checkin: emptySession(), roadmapDone: [],
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; }
  catch { return null; }
}

const CATEGORIES: Record<CareerSignal["category"], true> = { Healthcare: true, Business: true, Education: true, Military: true, Law: true, Trades: true, Political: true };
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
  if (!isRecord(value) || value.version !== "careerquest-survey-1.0" || !Array.isArray(value.careers)) return null;
  if (!isCount(value.answered_count) || !isCount(value.not_sure_count) || typeof value.has_direction !== "boolean") return null;
  const careers: CareerSignal[] = [];
  for (const item of value.careers.slice(0, 20)) {
    const signal = readSignal(item);
    if (!signal) return null;
    careers.push(signal);
  }
  const learning = readPreferences(value.learning);
  const location = readPreferences(value.location);
  if (!careers.length || !learning || !location) return null;
  return { version: "careerquest-survey-1.0", answered_count: value.answered_count, not_sure_count: value.not_sure_count, has_direction: value.has_direction, careers, learning, location };
}
function readSurvey(value: unknown): SurveyDraft {
  const survey: SurveyDraft = { answers: {}, step: 0, result: null };
  if (!isRecord(value) || !isRecord(value.answers)) return survey;
  for (const [id, answer] of Object.entries(value.answers).slice(0, 100)) {
    if (/^q\d{1,3}$/.test(id) && (answer === null || (isCount(answer) && answer >= 1 && answer <= 5))) survey.answers[id] = answer;
  }
  if (isCount(value.step) && Number.isInteger(value.step) && value.step >= 0 && value.step <= 5) survey.step = value.step;
  survey.result = readSurveyResult(value.result);
  return survey;
}

/** Turn a stored value back into session state. Anything missing or odd falls back to its default. */
export function parseSession(value: unknown): SessionState | null {
  if (!isRecord(value)) return null;
  const state = emptySessionState();
  if (isCharacterProfile(value.profile)) state.profile = value.profile;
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
  if (isCount(value.yearsChoice) && Number.isInteger(value.yearsChoice) && value.yearsChoice >= 0 && value.yearsChoice <= 8) state.yearsChoice = value.yearsChoice;
  // A trail, a check-in and roadmap ticks only mean something for a chosen career.
  if (!state.destination) return state;
  if (isKey(RATING_IDS, value.trailId)) state.trailId = value.trailId;
  state.preference = readPreference(value.preference);
  state.checkin = readCheckin(value.checkin);
  if (state.trailId && Array.isArray(value.roadmapDone)) {
    state.roadmapDone = value.roadmapDone.filter((item): item is string => typeof item === "string" && /^\d-\d$/.test(item)).slice(0, 40);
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
