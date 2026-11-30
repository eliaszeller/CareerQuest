// "Ask about my plan": what the drawer keeps, and how a conversation turns into a request.
// The conversation lives in sessionStorage only (this tab, gone when it closes) and never in a
// saved plan. Only the last eight turns are kept.
import type { ChatCheckin, ChatIntent, ChatResponse, ChatTurn } from "./contract";
import { attempt, CHAT_INTENTS, isKey, isRecord, readChat } from "./guards";
import type { SavedCheckin } from "./storage";

export const CHAT_KEY = "careerquest.chat.v1";
export const CHAT_TURNS = 8;

/** The six questions answered from the plan's facts, with no model involved. */
export const INTENTS: ReadonlyArray<{ id: ChatIntent; label: string }> = [
  { id: "this_term", label: "What should I do this term?" },
  { id: "worth_it", label: "Is it worth it?" },
  { id: "cost_difference", label: "How much more does one trail cost than another?" },
  { id: "real_cost", label: "What will I really pay?" },
  { id: "major", label: "Does my major matter?" },
  { id: "backup", label: "What if I don’t get in?" },
];

export type StudentEntry = { role: "student"; text: string; intent: ChatIntent | null };
export type AdvisorEntry = { role: "advisor"; answer: ChatResponse };
export type ChatEntry = StudentEntry | AdvisorEntry;

export type ChatState = {
  /** The career this conversation is about. Another career starts a new one. */
  soc: string | null;
  entries: ChatEntry[];
  /** An answer in this tab was written by the model, so the server's model is on. */
  modelSeen: boolean;
  /** The student has sent a question in their own words, so they have seen what is sent where. */
  noticed: boolean;
};

export function emptyChat(soc: string | null = null): ChatState {
  return { soc, entries: [], modelSeen: false, noticed: false };
}

/** An answer as plain text, for the history sent with the next question. */
export function answerText(answer: ChatResponse): string {
  const parts = answer.sentences.map((sentence) => sentence.text.trim()).filter(Boolean);
  for (const item of answer.ask) parts.push(`Ask your ${item.who}: ${item.question}`);
  return parts.join(" ").slice(0, 2000);
}

/** The conversation so far as the API takes it: the last eight turns, oldest first. */
export function historyFor(entries: ChatEntry[]): ChatTurn[] {
  return entries.slice(-CHAT_TURNS).map((entry): ChatTurn => entry.role === "student" ? { role: "student", text: entry.text } : { role: "advisor", text: answerText(entry.answer) })
    .filter((turn) => turn.text.length > 0);
}

/** The last three check-ins, as the chat request carries them. */
export function chatCheckins(checkins: SavedCheckin[]): ChatCheckin[] {
  return checkins.slice(-3).map((item) => ({ term: item.term, picks: item.picks.slice(0, 40).map((pick) => ({ title: pick.title, verdict: pick.verdict })) }));
}

/** Add a question and its answer, keeping only the last eight turns. */
export function addExchange(state: ChatState, question: StudentEntry, answer: ChatResponse): ChatState {
  return {
    ...state, entries: [...state.entries, question, { role: "advisor", answer } satisfies AdvisorEntry].slice(-CHAT_TURNS),
    modelSeen: state.modelSeen || answer.generated_by === "model", noticed: state.noticed || question.intent === null,
  };
}

/**
 * Whether the student can type their own question:
 * - "offered": an answer in this tab was model-written, so the model is on
 * - "off": the server has answered and no answer was model-written
 * - "unknown": nothing has been asked yet, so we cannot tell
 */
export function freeText(state: ChatState): "offered" | "off" | "unknown" {
  if (state.modelSeen) return "offered";
  return state.entries.some((entry) => entry.role === "advisor") ? "off" : "unknown";
}

/** Who wrote an answer, in words. A fixed reply with no facts behind it is not "from your plan". */
export function writtenBy(answer: ChatResponse): string {
  if (answer.generated_by === "model") return `Written by the class language model${answer.model ? ` (${answer.model})` : ""} from the facts in your plan, then checked. It can still be wrong: check anything that matters.`;
  return answer.facts.length > 0 ? "From your plan: built from its facts. No language model was used." : "A standard reply. No language model was used.";
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; }
  catch { return null; }
}

function parseEntry(value: unknown): ChatEntry | null {
  if (!isRecord(value)) return null;
  if (value.role === "student" && typeof value.text === "string" && value.text.trim() && value.text.length <= 600) {
    return { role: "student", text: value.text, intent: isKey(CHAT_INTENTS, value.intent) ? value.intent : null };
  }
  if (value.role === "advisor") {
    const answer = attempt(readChat, value.answer);
    return answer ? { role: "advisor", answer } : null;
  }
  return null;
}

/** Turn whatever was stored back into a conversation. Anything odd is dropped. */
export function parseChat(value: unknown): ChatState {
  if (!isRecord(value)) return emptyChat();
  const state = emptyChat(typeof value.soc === "string" && value.soc.length <= 20 ? value.soc : null);
  for (const item of Array.isArray(value.entries) ? value.entries.slice(-CHAT_TURNS) : []) {
    const entry = parseEntry(item);
    if (entry) state.entries.push(entry);
  }
  state.modelSeen = value.modelSeen === true;
  state.noticed = value.noticed === true;
  return state;
}

/** This tab's conversation about `soc`, or a new one when there is none or it was about another career. */
export function loadChat(soc: string, storage: StorageLike | null = defaultStorage()): ChatState {
  if (!storage) return emptyChat(soc);
  try {
    const raw = storage.getItem(CHAT_KEY);
    const state = raw ? parseChat(JSON.parse(raw)) : emptyChat();
    // Whether the model is on is about the server, not the career: it carries over.
    return state.soc === soc ? state : { ...emptyChat(soc), modelSeen: state.modelSeen, noticed: state.noticed };
  } catch { return emptyChat(soc); }
}

export function saveChat(state: ChatState, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(CHAT_KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

export function clearChat(storage: StorageLike | null = defaultStorage()): void {
  try { storage?.removeItem(CHAT_KEY); }
  catch { /* nothing to clear */ }
}
