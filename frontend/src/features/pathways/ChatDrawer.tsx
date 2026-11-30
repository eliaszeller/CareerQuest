import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { askPlan, CHAT_QUESTION_LIMIT } from "./api";
import { addExchange, chatCheckins, emptyChat, freeText, historyFor, INTENTS, loadChat, saveChat, writtenBy, type ChatState, type StudentEntry } from "./chat";
import type { ChatRequest, Grade, LifeStage, Living, Rating, StudyOption } from "./contract";
import { useAction } from "./hooks";
import { AskList, CitedList, FactList, problemText } from "./parts";
import type { SavedCheckin } from "./storage";
import "./pathways.css";

/** Everything about the plan that a question is asked against. */
export type ChatContext = {
  soc: string;
  title: string;
  lifeStage: LifeStage;
  grade: Grade | null;
  yearsCompleted: number;
  targetSalary?: number;
  study: StudyOption;
  living: Living;
  customTuition: number | null;
  trailId: Rating | null;
  checkins: SavedCheckin[];
};

type Props = { context: ChatContext; onClose: () => void };

const FOCUSABLE = "a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex='-1'])";

/**
 * "Ask about my plan": one drawer, opened from the header. Six ready-made questions always work.
 * A box for the student's own words appears only once the server has shown its model is on.
 */
export function ChatDrawer({ context, onClose }: Props) {
  const [chat, setChat] = useState<ChatState>(() => loadChat(context.soc));
  const [question, setQuestion] = useState("");
  const [retry, setRetry] = useState<StudentEntry | null>(null);
  const action = useAction();
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  // A different career is a different conversation.
  useEffect(() => { setChat((current) => current.soc === context.soc ? current : loadChat(context.soc)); }, [context.soc]);
  useEffect(() => { saveChat(chat); }, [chat]);
  // While it is open the page behind does not scroll, and focus goes back where it came from on close.
  useEffect(() => {
    opener.current = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    heading.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab" || !panel.current) return;
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.getClientRects().length > 0 || item === document.activeElement);
    if (!items.length) { event.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === heading.current || !panel.current.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !panel.current.contains(active))) { event.preventDefault(); first.focus(); }
  };

  const send = async (entry: StudentEntry) => {
    if (action.busy) return;
    setRetry(null);
    const request: ChatRequest = {
      soc: context.soc, life_stage: context.lifeStage, college_years_completed: context.yearsCompleted, study: context.study, living: context.living,
      history: historyFor(chat.entries),
    };
    if (context.targetSalary !== undefined) request.target_salary = context.targetSalary;
    if (context.customTuition !== null) request.custom_tuition = context.customTuition;
    if (context.trailId) request.trail_id = context.trailId;
    if (context.grade !== null && context.lifeStage === "high_school") request.grade = context.grade;
    const checkins = chatCheckins(context.checkins);
    if (checkins.length) request.checkins = checkins;
    if (entry.intent) request.intent = entry.intent;
    else request.question = entry.text;
    const answer = await action.run((signal) => askPlan(request, signal));
    if (!answer) { setRetry(entry); return; }
    setChat((current) => addExchange(current, entry, answer));
    if (!entry.intent) setQuestion("");
    window.setTimeout(() => {
      if (latest.current && typeof latest.current.scrollIntoView === "function") latest.current.scrollIntoView({ block: "start" });
      latest.current?.focus({ preventScroll: true });
    }, 0);
  };
  const sendTyped = () => {
    const text = question.trim().replace(/\s+/g, " ").slice(0, CHAT_QUESTION_LIMIT);
    if (text) void send({ role: "student", text, intent: null });
  };

  const typing = freeText(chat);
  const problem = action.error ? problemText(action.error, "answering that") : null;
  const lastAnswer = chat.entries.reduce((found, entry, index) => entry.role === "advisor" ? index : found, -1);

  return <div className="cq-chat-layer">
    <div className="cq-chat-backdrop" onClick={onClose} />
    <div className="cq-chat pw-page" role="dialog" aria-modal="true" aria-labelledby="cq-chat-title" ref={panel} onKeyDown={onKeyDown}>
      <header className="cq-chat-head">
        <div><h2 id="cq-chat-title" ref={heading} tabIndex={-1}>Ask about my plan</h2>
          <p>{context.title}. Answers come from the facts in your plan.</p></div>
        <button type="button" className="text-button cq-chat-close" onClick={onClose}>Close</button>
      </header>

      <div className="cq-chat-log" role="log" aria-live="polite" aria-label="Questions and answers">
        {chat.entries.length === 0 && <p className="pw-hint">Pick a question to start. Each answer shows the facts it rests on, and who to ask about anything we can’t see.</p>}
        {chat.entries.map((entry, index) => entry.role === "student"
          ? <p key={index} className="cq-chat-question"><span className="visually-hidden">You asked: </span>{entry.text}</p>
          : <div key={index} className="cq-chat-answer" ref={index === lastAnswer ? latest : undefined} tabIndex={index === lastAnswer ? -1 : undefined}>
            <span className="visually-hidden">Answer: </span>
            {entry.answer.cannot_answer && <p className="pw-generic">We can’t answer that from your plan.{entry.answer.ask.length > 0 ? " The people below can." : ""}</p>}
            {entry.answer.sentences.length > 0 && <CitedList items={entry.answer.sentences} facts={entry.answer.facts} prefix={`cq-chat-fact-${index}`} />}
            <AskList items={entry.answer.ask} />
            <FactList facts={entry.answer.facts} prefix={`cq-chat-fact-${index}`} summary={`Facts used (${entry.answer.facts.length})`} />
            <p className="pw-written-by">{writtenBy(entry.answer)}</p>
          </div>)}
        {action.busy && <p className="cq-chat-waiting" role="status">Looking at your plan…</p>}
        {problem && <div className="pw-error" role="alert"><strong>{problem.title}</strong> {problem.detail}
          {retry && <> <button type="button" className="pw-link" onClick={() => { void send(retry); }}>Try again</button></>}</div>}
      </div>

      <div className="cq-chat-ask">
        <fieldset className="cq-chat-intents">
          <legend>Ask one of these</legend>
          {/* While an answer is on its way the buttons stay focusable and ignore clicks, so keyboard focus is never dropped. */}
          <div>{INTENTS.map((intent) => <button key={intent.id} type="button" aria-disabled={action.busy || undefined}
            onClick={() => { void send({ role: "student", text: intent.label, intent: intent.id }); }}>{intent.label}</button>)}</div>
        </fieldset>
        {typing === "offered" && <div className="cq-chat-form">
          <label htmlFor="cq-chat-question">Or ask in your own words</label>
          {!chat.noticed && <p className="pw-privacy">Your question and a summary of your plan are sent to the class model server.</p>}
          <textarea id="cq-chat-question" rows={2} maxLength={CHAT_QUESTION_LIMIT} value={question} placeholder="e.g. Could I work part-time on this trail?" onChange={(event) => setQuestion(event.target.value)} />
          <div className="pw-inline-actions">
            <button type="button" className="primary-button" disabled={!question.trim() && !action.busy} aria-disabled={action.busy || undefined} onClick={sendTyped}>Ask</button>
            <small>{question.length} of {CHAT_QUESTION_LIMIT} characters</small>
          </div>
        </div>}
        {action.busy && <button type="button" className="pw-link" onClick={action.cancel}>Stop waiting</button>}
        {typing === "off" && <p className="pw-note cq-chat-off">Typed questions need the class language model, which is off on this server. The six questions above work without it.</p>}
        {chat.entries.length > 0 && <button type="button" className="pw-link cq-chat-clear" disabled={action.busy} onClick={() => { setChat({ ...emptyChat(context.soc), modelSeen: chat.modelSeen, noticed: chat.noticed }); action.reset(); setRetry(null); }}>Clear this conversation</button>}
      </div>
    </div>
  </div>;
}
