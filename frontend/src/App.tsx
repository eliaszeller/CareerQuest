import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Survey, JohnBusiness } from "./features/survey/Survey";
import { RetroLandscape, JohnToken } from "./features/roadmap/RetroLandscape";
import { buildMilestones } from "./features/roadmap/model";
import { useSkillGaps } from "./features/careers/useSkillGaps";
import { Sources } from "./features/careers/Sources";
import { CharacterBuilder, NavigationLock, ProfileSummary } from "./features/character/CharacterBuilder";
import { CharacterProfile, emptyProfile, toJourneyProfile } from "./features/character/model";
import { AdvisorSheet } from "./features/pathways/AdvisorSheet";
import { CheckInScreen, type SaveResult } from "./features/pathways/CheckInScreen";
import type { DestinationCard, LifeStage, Rating, StudyOption, Trail, TrailsRequest, TrailsResponse } from "./features/pathways/contract";
import { DestinationScreen } from "./features/pathways/DestinationScreen";
import { emptySession } from "./features/pathways/drafts";
import { usePlans, type Plans } from "./features/pathways/hooks";
import { defaultYearsCompleted, FIELDS, formatSavedDate, parseSalary, profileSkills, toPathChoice, toQuestPlan, type PathChoice, type QuestPlan } from "./features/pathways/model";
import { PathwayProgress, RatingBadge, RememberMe } from "./features/pathways/parts";
import { PlanGate } from "./features/pathways/PlanGate";
import { listPlans, planFor, putCheckin, putPlan, removePlan, setActive, setProfile, type PlanFields, type PlanStore, type SavedCheckin, type SavedPlan } from "./features/pathways/storage";
import { TrailMapScreen } from "./features/pathways/TrailMapScreen";
import { resolveRoute, useHashRoute, type RoutePath } from "./router";
import { emptySessionState, readSession, writeSession, type SessionState } from "./session";

const journey = [
  { number: "01", label: "Build", text: "Turn your experiences, interests, and goals into an editable character." },
  { number: "02", label: "Explore", text: "See careers that suit you, with real pay, entry education, and outlook." },
  { number: "03", label: "Choose", text: "Compare the trails to one career by pace, time, and cost—including lower-cost routes." },
  { number: "04", label: "Act", text: "Check in each semester for what to take next, and leave with a 90-day roadmap." },
];

/** What each screen is called in the browser tab and when a screen reader announces a move. */
const TITLES: Record<RoutePath, string> = {
  "/": "Home", "/start": "Start your character", "/build": "Character builder", "/resume": "Character builder from a résumé",
  "/character": "Your character", "/destination": "Choose your destination", "/trails": "Trail map", "/checkin": "Semester check-in",
  "/sheet": "Advisor sheet", "/simulation": "Simulation", "/roadmap": "90-day roadmap", "/sources": "Data sources and credits", "/survey": "Career survey",
};
/** Screens that open a saved plan when reached directly, for example from a bookmark. */
const PLAN_ROUTES: readonly RoutePath[] = ["/trails", "/checkin", "/sheet", "/simulation", "/roadmap"];

type Destination = { soc: string; title: string };

type ResumeDraft = {
  name: string | null;
  education: string[];
  experience: string[];
  skills: string[];
  certifications: string[];
  projects: string[];
};

type ResumeResult = {
  filename: string;
  character_count: number;
  draft: ResumeDraft;
  message: string;
};

function Brand({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button className="brand brand-button" type="button" disabled={disabled} onClick={onClick} aria-label="CareerQuest home">
      <span className="brand-mark" aria-hidden="true">CQ</span>
      <span>CareerQuest</span>
    </button>
  );
}

function CharacterComplete({ result, profile, remember, onRemember, onEdit, onUseCharacter }: { result: ResumeResult; profile: CharacterProfile; remember: boolean; onRemember: (remember: boolean) => void; onEdit: () => void; onUseCharacter: () => void }) {
  const name = result.draft.name || "Your character";
  return <main id="main" className="character-select-page">
    <div className="character-select-heading"><div><p className="kicker">Player 01 · Ready to explore</p><h1>Choose your pathfinder.</h1></div></div>
    <section className="character-selector-shell john-selector">
      <section className="active-character"><div className="john-stage"><RetroLandscape /><JohnToken large /></div><p className="character-name">{name}</p><h2>John Business</h2><p>Your character for every career adventure. Your interests and experience shape the path—not the suit.</p><button className="primary-button" onClick={onUseCharacter}>Use this character →</button><RememberMe checked={remember} onChange={onRemember} /></section>
      <ProfileSummary profile={profile} />
    </section>
    <div className="character-select-footer"><button className="text-button" onClick={onEdit}>← Edit my character</button><span>One familiar face. Every career remains open.</span></div>
  </main>;
}

type Impact = { growth: number; income: number; flexibility: number; stability: number };
const simulationScenarios = [
  { title: "The stretch opportunity", context: "Your manager offers you ownership of a high-visibility project. It could accelerate your move, but the deadline overlaps with the course you planned to finish.", choices: [
    { label: "Take full ownership", detail: "Prioritize visibility and learn on the job.", impact: { growth: 3, income: 2, flexibility: -2, stability: 0 }, feedback: "You gain executive exposure and a strong résumé story, but your schedule tightens." },
    { label: "Co-lead the project", detail: "Share delivery while protecting learning time.", impact: { growth: 2, income: 1, flexibility: 1, stability: 2 }, feedback: "You build credibility with less burnout risk, though recognition is shared." },
    { label: "Finish the credential", detail: "Decline and keep the original development plan.", impact: { growth: 1, income: 0, flexibility: 2, stability: 3 }, feedback: "You protect momentum on your credential, but delay a visible leadership opportunity." },
  ]},
  { title: "The offer tradeoff", context: "An adjacent-role offer arrives sooner than expected. It pays more now, but the work is less directly connected to your target role.", choices: [
    { label: "Accept the offer", detail: "Take the immediate income and build from inside.", impact: { growth: 1, income: 3, flexibility: 0, stability: 2 }, feedback: "Your financial position improves and you gain access, but the route becomes less direct." },
    { label: "Negotiate the scope", detail: "Ask for target-role projects and development support.", impact: { growth: 3, income: 2, flexibility: 1, stability: 1 }, feedback: "You create a stronger bridge role and demonstrate clear career intent." },
    { label: "Keep searching", detail: "Hold out for stronger alignment.", impact: { growth: 2, income: -1, flexibility: 2, stability: -1 }, feedback: "You preserve alignment, while accepting more short-term uncertainty." },
  ]},
  { title: "The sustainability test", context: "Three months into your route, the workload is working—but it is starting to crowd out recovery, relationships, and other priorities.", choices: [
    { label: "Push through", detail: "Maintain pace until the next milestone.", impact: { growth: 3, income: 2, flexibility: -3, stability: -1 }, feedback: "Progress accelerates, but the path becomes harder to sustain." },
    { label: "Reduce the scope", detail: "Keep the goal while extending the timeline.", impact: { growth: 1, income: 0, flexibility: 3, stability: 2 }, feedback: "The route slows slightly and becomes much more sustainable." },
    { label: "Ask for support", detail: "Use mentors, peers, or your manager to rebalance.", impact: { growth: 2, income: 1, flexibility: 2, stability: 3 }, feedback: "You preserve momentum and create a stronger support system." },
  ]},
];

function SimulationScreen({ result, plan, path, onBack, onRoadmap }: { result: ResumeResult; plan: QuestPlan; path: PathChoice; onBack: () => void; onRoadmap: () => void }) {
  const [round, setRound] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [scores, setScores] = useState<Impact>({ growth: 50, income: 50, flexibility: 50, stability: 50 });
  const [history, setHistory] = useState<string[]>([]);
  const complete = round >= simulationScenarios.length;
  const scenario = simulationScenarios[Math.min(round, simulationScenarios.length - 1)];

  const choose = (index: number) => {
    if (selectedChoice !== null) return;
    const choice = scenario.choices[index];
    setSelectedChoice(index);
    setScores((current) => ({ growth: current.growth + choice.impact.growth * 5, income: current.income + choice.impact.income * 5, flexibility: current.flexibility + choice.impact.flexibility * 5, stability: current.stability + choice.impact.stability * 5 }));
    setHistory((current) => [...current, choice.label]);
  };
  const next = () => { setRound((current) => current + 1); setSelectedChoice(null); };

  return <main id="main" className="simulation-page">
    <div className="simulation-heading"><div><p className="kicker">Optional · Simulation</p><h1>Test your route.</h1><p>{result.draft.name || "Your"} · {path.label} toward <strong>{plan.role}</strong></p></div><PathwayProgress current="trails" /></div>
    <div className="simulation-layout">
      <section className="scenario-panel">
        {!complete ? <>
          <div className="scenario-progress"><span>Decision {round + 1} of {simulationScenarios.length}</span><progress value={round + 1} max={simulationScenarios.length}>{round + 1} of 3</progress></div>
          <p className="scenario-label">Career moment</p><h2>{scenario.title}</h2><p className="scenario-context">{scenario.context}</p>
          <div className="decision-list">{scenario.choices.map((choice, index) => <button key={choice.label} type="button" className={selectedChoice === index ? "selected" : ""} disabled={selectedChoice !== null} onClick={() => choose(index)}><span>{String.fromCharCode(65 + index)}</span><div><strong>{choice.label}</strong><small>{choice.detail}</small></div></button>)}</div>
          {selectedChoice !== null && <div className="decision-feedback" role="status"><strong>What changes</strong><p>{scenario.choices[selectedChoice].feedback}</p><button className="primary-button" type="button" onClick={next}>{round === simulationScenarios.length - 1 ? "See my results →" : "Next decision →"}</button></div>}
        </> : <div className="simulation-results"><p className="scenario-label">Simulation complete</p><h2>Your route has a shape.</h2><p>Your decisions favored <strong>{Object.entries(scores).sort((a,b) => b[1] - a[1])[0][0]}</strong>. This is not a prediction—it shows the tradeoffs your choices consistently prioritized.</p><div className="decision-recap">{history.map((item, index) => <span key={item}><b>{index + 1}</b>{item}</span>)}</div><button className="primary-button" type="button" onClick={onRoadmap}>View my roadmap →</button></div>}
      </section>
      <aside className="impact-panel"><p className="panel-eyebrow">Live impact</p><h2>Your tradeoff profile</h2>{Object.entries(scores).map(([label, value]) => <div className="impact-row" key={label}><div><span>{label}</span><strong>{value}</strong></div><progress value={Math.max(0, Math.min(100, value))} max="100">{value}</progress></div>)}<div className="route-summary"><small>Selected route</small><strong>{path.label}</strong><span>{plan.role}</span></div><p>Scores show relative emphasis inside this simulation—not guaranteed outcomes.</p></aside>
    </div>
    <div className="quest-footer"><button className="text-button" type="button" onClick={onBack}>← Back to trail map</button><button className="primary-button" type="button" onClick={onRoadmap}>View roadmap →</button></div>
  </main>;
}

function RoadmapScreen({ result, plan, path, profile, done, setDone, onBack }: { result: ResumeResult; plan: QuestPlan; path: PathChoice; profile: CharacterProfile; done: string[]; setDone: (done: string[]) => void; onBack: () => void }) {
  const gaps = useSkillGaps(plan.role, result.draft.skills);
  const milestones = buildMilestones(plan, path.id, profile, gaps);
  const total = milestones.reduce((sum, phase) => sum + phase.items.length, 0);
  const toggle = (id: string) => setDone(done.includes(id) ? done.filter(value => value !== id) : [...done, id]);
  const cleared = milestones.map((phase, index) => phase.items.every((_, task) => done.includes(`${index}-${task}`)));
  return <main id="main" className="roadmap-page retro-roadmap">
    <div className="roadmap-heading"><div><p className="kicker">World 01 · Your action plan</p><h1>Your next 90 days.</h1><p>{result.draft.name || "Your"} · {path.label} toward <strong>{plan.role}</strong></p></div><div className="roadmap-counter" role="status">★ {done.length} / {total} actions complete</div></div>
    <section className="roadmap-world" aria-label="Four roadmap checkpoints"><RetroLandscape /><div className="world-hud"><span>CAREERQUEST / WORLD 01</span><span>PLAYER · JOHN BUSINESS</span></div><div className="world-checkpoints">{milestones.map((phase,index)=><a href={`#milestone-${index}`} key={phase.phase} className={cleared[index] ? "cleared" : ""}><b>{cleared[index] ? "★" : `0${index+1}`}</b><strong>{["Research", "Practice", "Experience", "Decide"][index]}</strong><span>{phase.phase}</span></a>)}</div><div className="world-player"><JohnToken /><span>YOUR NEXT MOVE</span></div></section>
    <section className="roadmap-brief"><div><p className="kicker">The mission</p><h2>Build evidence. Make a decision.</h2><p>Each checkpoint has a concrete deliverable. Mark an action complete when you have the evidence described below. These 90 days are for preparation and exploration; qualifying for {plan.role} may take longer.</p></div><div><strong>What this plan is built on</strong><p>This trail’s published price: {plan.budget}<br/>Longer-term horizon: {plan.horizon}<br/>Priorities you picked: {plan.priorities.join(" · ") || "None yet"}</p><small>Your ticks are kept in this browser tab until you close it. Print a copy to keep them longer.</small></div></section>
    <section className="roadmap-timeline">{milestones.map((phase,index)=><article id={`milestone-${index}`} key={phase.phase} tabIndex={-1}><div className="checkpoint-title"><span className="timeline-marker">{cleared[index] ? "★" : index+1}</span><p>{phase.phase}</p><span className="checkpoint-state">{cleared[index] ? "Complete" : "In progress"}</span></div><h2>{phase.title}</h2><p className="checkpoint-reward">Deliverable: {phase.reward}</p><div>{phase.items.map((item,task)=>{const id=`${index}-${task}`;return <label key={id} className={done.includes(id) ? "complete" : ""}><input type="checkbox" checked={done.includes(id)} onChange={()=>toggle(id)}/><span><strong>{item.title}</strong><small>{item.proof}</small></span></label>;})}</div></article>)}</section>
    <div className="quest-footer"><button className="text-button" onClick={onBack}>← Back to check-in</button><button className="primary-button" onClick={()=>window.print()}>Print my roadmap</button></div>
  </main>;
}

function Onboarding({ view, onBack, onSelect, resumeResult, remember, onRemember, onUseCharacter, profile, builderStep, onProfileChange, onBuilderStep, onApprove, onReset }: { view: RoutePath; onBack: () => void; onSelect: (view: RoutePath) => void; resumeResult: ResumeResult | null; remember: boolean; onRemember: (remember: boolean) => void; onUseCharacter: () => void; profile: CharacterProfile; builderStep: number; onProfileChange: (profile: CharacterProfile) => void; onBuilderStep: (step: number) => void; onApprove: (profile: CharacterProfile) => void; onReset: () => void }) {
  if (view === "/character" && resumeResult) {
    return <CharacterComplete result={resumeResult} profile={profile} remember={remember} onRemember={onRemember} onEdit={() => { onBuilderStep(3); onSelect("/build"); }} onUseCharacter={onUseCharacter} />;
  }
  if (view === "/build" || view === "/resume") {
    return <CharacterBuilder profile={profile} step={builderStep} resumeFirst={view === "/resume"} onChange={onProfileChange} onStep={onBuilderStep} onBack={() => onSelect("/start")} onApprove={onApprove} onReset={onReset} />;
  }

  return (
    <main id="main" className="onboarding-page">
      <button className="back-button" type="button" onClick={onBack}>← Back home</button>
      <section className="onboarding-intro">
        <p className="kicker">Begin your journey</p>
        <h1 className="onboarding-title">How would you like to build your character?</h1>
        <p>Choose the route that works for you. Both create an editable draft—nothing is finalized without your approval.</p>
      </section>
      <div className="method-grid">
        <button className="method-card manual-card" type="button" onClick={() => onSelect("/build")}>
          <span className="method-icon" aria-hidden="true">✦</span>
          <span className="method-label">Recommended</span>
          <strong>Build my character</strong>
          <span>Answer a few guided questions about your experience, interests, priorities, and goals.</span>
          <i>About 5 minutes →</i>
        </button>
        <button className="method-card resume-card" type="button" onClick={() => { onBuilderStep(0); onSelect("/resume"); }}>
          <span className="method-icon" aria-hidden="true">↥</span>
          <span className="method-label">Faster start</span>
          <strong>Build from my résumé</strong>
          <span>Upload a résumé and review the profile CareerQuest proposes from it.</span>
          <i>PDF, DOCX, or TXT →</i>
        </button>
      </div>
      <p className="onboarding-note">No résumé needed. Classes, hobbies, projects, and helping others all belong in your story.</p>
    </main>
  );
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The saved plan the student was last working on, the way back into it, and their other plans. */
function WelcomeBack({ plan, others, name, onCheckIn, onTrailMap, onSwitch, onClear }: { plan: SavedPlan; others: SavedPlan[]; name: string; onCheckIn: () => void; onTrailMap: () => void; onSwitch: (soc: string) => void; onClear: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirming) keep.current?.focus(); }, [confirming]);
  useEffect(() => { setConfirming(false); }, [plan.soc]);
  const last = plan.checkins.length ? plan.checkins[plan.checkins.length - 1] : null;
  const losing = [
    plan.checkins.length ? `its ${plural(plan.checkins.length, "check-in")} (${plan.checkins.map((item) => item.term).join(", ")})` : "the trail you chose",
    ...(!others.length && name ? [`your remembered character, ${name}`] : []),
  ];
  return <section className="pw-welcome" aria-labelledby="pw-welcome-title">
    <div>
      <p className="kicker">Saved on this device</p>
      <h2 id="pw-welcome-title" tabIndex={-1}>Welcome back{name ? `, ${name}` : ""}.</h2>
      <p>Your summit is <strong>{plan.title}</strong>, by the <RatingBadge rating={plan.trail_id} /> trail.{" "}
        {last ? `Last check-in: ${last.term}, saved ${formatSavedDate(last.saved_at)}.` : `Plan saved ${formatSavedDate(plan.saved_at)}. No check-ins yet.`}</p>
    </div>
    <div className="pw-welcome-actions">
      <button className="primary-button" type="button" onClick={onCheckIn}>Start this semester’s check-in <span aria-hidden="true">→</span></button>
      <button className="text-button" type="button" onClick={onTrailMap}>See my trail map</button>
      <button className="pw-link" type="button" aria-expanded={confirming} onClick={() => setConfirming(!confirming)}>Clear my saved plan</button>
    </div>
    {confirming && <div className="pw-confirm" role="group" aria-label="Confirm removing this plan">
      <p><strong>Remove your {plan.title} plan from this device?</strong> This deletes {losing.join(" and ")}. It can’t be undone.
        {others.length > 0 && ` Your other saved ${others.length === 1 ? "plan" : "plans"} (${others.map((item) => item.title).join(", ")}) will stay.`}</p>
      <div className="pw-inline-actions">
        <button ref={keep} className="text-button" type="button" onClick={() => setConfirming(false)}>Keep my plan</button>
        <button className="pw-danger" type="button" onClick={() => { setConfirming(false); onClear(); }}>Yes, remove it</button>
      </div>
    </div>}
    {others.length > 0 && <div className="pw-other-plans">
      <h3>Your other saved plans</h3>
      <ul>{others.map((item) => <li key={item.soc}>
        <div><strong>{item.title}</strong><span><RatingBadge rating={item.trail_id} compact /> trail · {item.checkins.length ? plural(item.checkins.length, "check-in") : "no check-ins yet"}</span></div>
        <button className="text-button" type="button" onClick={() => onSwitch(item.soc)}>Switch to {item.title}</button>
      </li>)}</ul>
    </div>}
  </section>;
}

/** Says so when saved plans on this device cannot be used. Nothing is ever dropped without a word. */
function StorageNotes({ plans }: { plans: Plans }) {
  const damaged = plans.issue === "unreadable" || plans.legacy === "unreadable";
  if (!plans.issue && !damaged && !plans.skipped) return null;
  return <div className="pw-storage-notes" role="status">
    {plans.issue === "newer" && <p>A newer version of CareerQuest saved a plan on this device. This version can’t open it and won’t change it, so nothing new can be saved here until CareerQuest is updated. You can still explore.</p>}
    {plans.issue === "unreadable" && <p>The plan saved on this device is damaged and can’t be opened. Nothing new can be saved here until it is removed.</p>}
    {!plans.issue && plans.legacy === "unreadable" && <p>An older plan saved on this device is damaged and can’t be opened. Your other plans are fine.</p>}
    {plans.skipped > 0 && <p>{plans.skipped === 1 ? "One saved plan was damaged and has" : `${plans.skipped} saved plans were damaged and have`} been left out.</p>}
    {damaged && plans.issue !== "newer" && <button className="pw-link" type="button" onClick={plans.discardUnreadable}>Remove the damaged plan</button>}
  </div>;
}

/** The session this tab starts with: what it had in progress, else what is remembered on this device. */
function startState(stored: SessionState | null, store: PlanStore, path: RoutePath): SessionState {
  const state = stored ?? { ...emptySessionState(), profile: store.profile ?? emptyProfile(), remember: Boolean(store.profile) };
  const active = planFor(store, store.active);
  return !state.destination && active && PLAN_ROUTES.includes(path) ? { ...state, ...planChoices(active, state) } : state;
}

/** The session fields a saved plan stands for. */
function planChoices(plan: SavedPlan, state: SessionState): Partial<SessionState> {
  const same = state.destination?.soc === plan.soc;
  return {
    destination: { soc: plan.soc, title: plan.title }, trailId: plan.trail_id, study: plan.study, yearsChoice: plan.college_years_completed,
    prefs: { ...state.prefs, salary: plan.target_salary ? plan.target_salary.toLocaleString("en-US") : "" },
    // Work in progress on the same plan is kept; another plan starts clean.
    checkin: same ? state.checkin : emptySession(),
    roadmapDone: same && state.trailId === plan.trail_id ? state.roadmapDone : [],
  };
}

export function App() {
  const { path, lost, navigate } = useHashRoute();
  const plans = usePlans();
  const { store } = plans;
  const [navigationLocked, setNavigationLocked] = useState(false);
  const [state, setState] = useState<SessionState>(() => startState(readSession(), store, path));
  const [trailsData, setTrailsData] = useState<TrailsResponse | null>(null);
  const [notice, setNotice] = useState<{ path: RoutePath; text: string } | null>(null);
  useEffect(() => { writeSession(state); }, [state]);
  const patch = useCallback((change: Partial<SessionState>) => setState((current) => ({ ...current, ...change })), []);

  const { profile, remember, survey, prefs, destination, study, trailId, checkin, roadmapDone } = state;
  const approved = profile.approval_status === "approved";
  const resumeResult = approved ? toJourneyProfile(profile) : null;
  const activePlan = planFor(store, store.active);
  const plan = planFor(store, destination?.soc);
  const lifeStage: LifeStage = profile.life_stage ?? plan?.life_stage ?? activePlan?.life_stage ?? "college";
  const yearsCompleted = state.yearsChoice ?? defaultYearsCompleted(lifeStage);
  const targetSalary = parseSalary(prefs.salary);
  const skills = useMemo(() => profileSkills(profile), [profile]);

  // ---- which screen: the one in the address bar, or the earliest step still to do
  const target = resolveRoute(path, {
    character: approved, draft: !approved && Boolean(profile.name || profile.life_stage || profile.goal || profile.entries.length),
    destination: destination !== null, trail: trailId !== null, saved: activePlan !== null,
  });
  const view = lost ? "/" : target.path;
  const reason = lost ? "That page doesn’t exist, so we’ve brought you to the start." : target.reason;
  useEffect(() => {
    if (view === path && !lost) return;
    navigate(view, { replace: true });
    if (reason) setNotice({ path: view, text: reason });
  }, [view, path, lost, reason, navigate]);
  const shownNotice = notice && notice.path === view ? notice.text : null;

  // ---- on every move: top of the page, focus on its heading, and a title that names it
  const shown = useRef(view);
  useEffect(() => {
    document.title = view === "/" ? "CareerQuest — Build your next move" : `${TITLES[view]} · CareerQuest`;
    if (shown.current === view) return;
    shown.current = view;
    window.scrollTo(0, 0);
    const heading = document.querySelector<HTMLElement>("main h1");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [view]);

  const go = (next: RoutePath) => { setNotice(null); navigate(next); };
  const openSurvey = () => { if (view !== "/survey") patch({ surveyReturn: view }); go("/survey"); };

  // ---- saved plans
  const planFields = (rating: Rating): PlanFields | null => {
    if (!destination) return null;
    const fields: PlanFields = { soc: destination.soc, title: destination.title, trail_id: rating, study, life_stage: lifeStage, college_years_completed: yearsCompleted };
    if (targetSalary !== undefined) fields.target_salary = targetSalary;
    return fields;
  };
  const remembered = remember ? profile : null;
  const completeResumeCharacter = (confirmed: CharacterProfile) => {
    patch({ profile: confirmed });
    if (remember && activePlan) plans.update((current) => setProfile(current, confirmed));
    go("/character");
  };
  const changeRemember = (value: boolean) => {
    patch({ remember: value });
    if (activePlan) plans.update((current) => setProfile(current, value ? profile : null));
  };
  const resetCharacter = () => {
    patch({ profile: emptyProfile(), builderStep: 0, remember: false, destination: null, trailId: null, checkin: emptySession(), roadmapDone: [] });
    setTrailsData(null);
    if (store.profile) plans.update((current) => setProfile(current, null));
  };

  const chooseDestination = (card: DestinationCard | Destination) => {
    if (destination?.soc !== card.soc) {
      // Another career is another plan: its own trail, check-ins and ticks. One saved earlier comes back as it was.
      const saved = planFor(store, card.soc);
      patch({
        destination: { soc: card.soc, title: card.title }, trailId: saved ? saved.trail_id : null, checkin: emptySession(), roadmapDone: [],
        ...(saved ? { study: saved.study, yearsChoice: saved.college_years_completed } : {}),
      });
      setTrailsData(null);
    }
    go("/trails");
  };
  const selectTrail = (rating: Rating) => patch(rating === trailId ? {} : { trailId: rating, roadmapDone: [] });
  const continueWithTrail = (chosen: Trail) => {
    selectTrail(chosen.id);
    const fields = planFields(chosen.id);
    if (fields) plans.update((current) => putPlan(current, fields, remembered));
    go("/checkin");
  };
  const saveCheckin = (entry: SavedCheckin): SaveResult => {
    const fields = trailId ? planFields(trailId) : null;
    if (!fields) return { saved: false, dropped: [] };
    let dropped: string[] = [];
    const saved = plans.update((current) => {
      const next = putCheckin(current, fields, entry, remembered);
      dropped = next.dropped;
      return next.store;
    });
    return { saved, dropped };
  };
  const resumePlan = (saved: SavedPlan, next: RoutePath) => {
    patch(planChoices(saved, state));
    if (destination?.soc !== saved.soc) setTrailsData(null);
    go(next);
  };
  const clearSavedPlan = (soc: string) => {
    const left = plans.update((current) => removePlan(current, soc));
    if (destination?.soc === soc) { patch({ destination: null, trailId: null, checkin: emptySession(), roadmapDone: [] }); setTrailsData(null); }
    if (left && Object.keys(store.plans).length <= 1) patch({ remember: false });
    // The card may have gone: put focus where the student can carry on from.
    window.setTimeout(() => (document.querySelector<HTMLElement>("#pw-welcome-title") ?? document.querySelector<HTMLElement>("main h1"))?.focus(), 0);
  };
  const rememberLoaded = useCallback((data: TrailsResponse) => setTrailsData(data), []);
  const changeStudy = useCallback((next: StudyOption) => patch({ study: next }), [patch]);
  const trailGone = useCallback(() => {
    patch({ trailId: null, roadmapDone: [] });
    navigate("/trails", { replace: true });
    setNotice({ path: "/trails", text: "The trail you saved isn’t offered for this career any more. Choose one of the trails below." });
  }, [patch, navigate]);

  const scrollToHow = () => document.querySelector("#how")?.scrollIntoView({ behavior: "smooth" });

  const landing = <main id="main">
        <section className="hero" id="top">
          <div className="eyebrow"><span /> Your career is not a straight line</div>
          <h1>Build your character.<br /><em>Explore your future.</em></h1>
          <p className="hero-copy">
            Turn what you know about yourself into career paths you can compare, test, and act on—without pretending anyone can predict your future.
          </p>
          <div className="hero-actions">
            <button className="primary-button" type="button" onClick={() => go("/start")}>Build my character <span aria-hidden="true">→</span></button>
            <button className="text-button" type="button" onClick={scrollToHow}>See how it works <span aria-hidden="true">↓</span></button>
          </div>
          <p className="microcopy">No account required · Unsaved work stays in this browser tab until you close it · Once you choose a trail, your plan is kept in this browser only</p>
          <StorageNotes plans={plans} />
          {activePlan && <WelcomeBack plan={activePlan} others={listPlans(store).filter((item) => item.soc !== activePlan.soc)} name={store.profile?.name ?? ""}
            onCheckIn={() => resumePlan(activePlan, "/checkin")} onTrailMap={() => resumePlan(activePlan, "/trails")}
            onSwitch={(soc) => { plans.update((current) => setActive(current, soc)); }} onClear={() => clearSavedPlan(activePlan.soc)} />}

          <div className="quest-card" aria-label="Example career journey map">
            <div className="card-topline">
              <span>Quest preview</span>
              <span className="status"><i /> Ready to explore</span>
            </div>
            <div className="path-map" aria-hidden="true">
              <div className="path-line" />
              <div className="node node-one"><span>YOU</span><b>Character</b></div>
              <div className="node node-two"><span>▲</span><b>Destination</b></div>
              <div className="node node-three"><span>●■◆</span><b>Trails</b></div>
              <div className="node node-four"><span>✓</span><b>Check-in</b></div>
            </div>
            <div className="resource-strip">
              <span>More than salary</span>
              <ul>
                <li>Fit</li><li>Growth</li><li>Wellbeing</li><li>Flexibility</li><li>Stability</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="mascot-invite"><JohnBusiness>Not sure where to begin? I’m John Business, your CareerQuest guide. Let’s discover what matters to you—one small step at a time.</JohnBusiness><button className="primary-button" onClick={openSurvey}>Find my direction · Take the survey →</button></section>
        <section className="journey-section" id="how">
          <div className="section-heading">
            <p className="kicker">A guided journey</p>
            <h2>Four steps. Your choices.</h2>
            <p>CareerQuest pairs public career data with a plan you can bring back every semester.</p>
          </div>
          <div className="journey-grid">
            {journey.map((item) => (
              <article key={item.number}>
                <span className="step-number">{item.number}</span>
                <h3>{item.label}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="trust-section" id="trust">
          <div>
            <p className="kicker">Designed around you</p>
            <h2>Guidance with guardrails.</h2>
          </div>
          <div className="trust-points">
            <p><strong>You stay in control.</strong> Edit every AI suggestion before it becomes part of your character.</p>
            <p><strong>Your options stay open.</strong> Test scores and past experience never lock you out of a career path.</p>
            <p><strong>The math is transparent.</strong> Game outcomes come from visible rules—not a hidden AI score.</p>
          </div>
        </section>
      </main>;

  const screen = (): ReactNode => {
    if (view === "/sources") return <Sources onBack={() => go("/")} />;
    if (view === "/survey") {
      return <Survey state={survey} onChange={(next) => patch({ survey: next })} onExit={() => go(state.surveyReturn)} onChoose={(career) => {
        const field = FIELDS.find((item) => item === career);
        patch(field ? { selectedCareer: career, prefs: { ...prefs, field, mode: "idea" } } : { selectedCareer: career });
        go(approved ? "/character" : "/start");
      }} />;
    }
    if (view === "/start" || view === "/build" || view === "/resume" || view === "/character") {
      return <Onboarding view={view} onBack={() => go("/")} onSelect={go} resumeResult={resumeResult} remember={remember} onRemember={changeRemember} onUseCharacter={() => go("/destination")}
        profile={profile} builderStep={state.builderStep} onProfileChange={(next) => patch({ profile: next })} onBuilderStep={(step) => patch({ builderStep: step })} onApprove={completeResumeCharacter} onReset={resetCharacter} />;
    }
    if (view === "/destination") {
      const back = approved ? { label: "← Back to character", to: "/character" as const } : { label: "← Back home", to: "/" as const };
      return <DestinationScreen profile={profile} survey={survey.result} prefs={prefs} onPrefs={(next) => patch({ prefs: next })} selectedSoc={destination?.soc ?? null}
        remember={remember} onRemember={changeRemember} backLabel={back.label} onBack={() => go(back.to)} onOpenSurvey={openSurvey} onContinue={chooseDestination} />;
    }
    if (view === "/" || !destination) return landing;
    if (view === "/trails" || !trailId) {
      return <TrailMapScreen soc={destination.soc} title={destination.title} lifeStage={lifeStage} skills={skills} goal={profile.goal} priorities={prefs.priorities}
        targetSalary={targetSalary} study={study} yearsCompleted={yearsCompleted} selectedTrail={trailId} preference={state.preference} onPreference={(next) => patch({ preference: next })}
        cached={trailsData} onLoaded={rememberLoaded} onStudy={changeStudy} onYears={(years) => patch({ yearsChoice: years })} onSelectTrail={selectTrail} onSwitchDestination={chooseDestination}
        onBack={() => go("/destination")} onContinue={continueWithTrail} onSimulation={(chosen) => { selectTrail(chosen.id); go("/simulation"); }} />;
    }
    const request: TrailsRequest = { soc: destination.soc, life_stage: lifeStage, college_years_completed: yearsCompleted };
    if (targetSalary !== undefined) request.target_salary = targetSalary;
    return <PlanGate request={request} title={destination.title} trailId={trailId} cached={trailsData} onLoaded={rememberLoaded} onTrailGone={trailGone}
      onPickAnother={() => go("/destination")} onHome={() => go("/")}>{(data, trail) => {
        if (view === "/checkin") {
          return <CheckInScreen soc={destination.soc} title={data.occupation.title} trailRating={trailId} trailName={trail.name} skills={skills}
            history={plan ? plan.checkins : []} session={checkin} onSession={(next) => patch({ checkin: next })} onSaveCheckin={saveCheckin}
            onBack={() => go("/trails")} onSheet={() => go("/sheet")} onRoadmap={() => go("/roadmap")} />;
        }
        if (view === "/sheet") {
          return <AdvisorSheet data={data} trail={trail} studentName={profile.name.trim()} targetSalary={targetSalary} study={study} session={checkin}
            lastSaved={plan && plan.checkins.length ? plan.checkins[plan.checkins.length - 1] : null} onBack={() => go("/checkin")} />;
        }
        const character = toJourneyProfile(profile);
        const questPlan = toQuestPlan(destination.title, trail, study, targetSalary, prefs.priorities);
        const pathChoice = toPathChoice(trailId, trail);
        if (view === "/simulation") {
          return <SimulationScreen result={character} plan={questPlan} path={pathChoice} onBack={() => go("/trails")} onRoadmap={() => go("/roadmap")} />;
        }
        return <RoadmapScreen profile={{ ...profile, life_stage: lifeStage }} done={roadmapDone} setDone={(done) => patch({ roadmapDone: done })} result={character} plan={questPlan} path={pathChoice} onBack={() => go("/checkin")} />;
      }}</PlanGate>;
  };

  return (
    <NavigationLock.Provider value={setNavigationLocked}><div className="site-shell">
      <header className="topbar">
        <Brand onClick={() => go("/")} disabled={navigationLocked} />
        <nav aria-label="Primary navigation">
          {view === "/" && <a href="#how">How it works</a>}
          {view === "/" && <a href="#trust">Privacy</a>}
          <button className="text-button" type="button" disabled={navigationLocked} onClick={openSurvey}>Career survey</button>
          <button className="nav-cta" type="button" disabled={navigationLocked} onClick={() => go("/start")}>Start your quest</button>
        </nav>
      </header>

      {/* Read out by screen readers when the screen changes. Focus also moves to the new heading. */}
      <p className="visually-hidden" aria-live="polite">{`${TITLES[view]} screen.${shownNotice ? ` ${shownNotice}` : ""}`}</p>
      {shownNotice && <p className="pw-redirect">{shownNotice}</p>}
      {state.selectedCareer && view !== "/survey" && view !== "/sheet" && <aside className="survey-selection"><strong>Exploring {state.selectedCareer}.</strong> Your destination list will start in this field. You can still choose any direction. <button className="text-button" onClick={openSurvey} disabled={navigationLocked}>Review survey</button></aside>}
      {screen()}

      <footer>
        <span>CareerQuest</span>
        <p>Educational guidance, not a guarantee of career outcomes.</p>
        <button className="text-button" type="button" disabled={navigationLocked} onClick={() => go("/sources")}>Data sources and credits</button>
      </footer>
    </div></NavigationLock.Provider>
  );
}
