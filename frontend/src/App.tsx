import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Survey, JohnBusiness } from "./features/survey/Survey";
import { Sources } from "./features/careers/Sources";
import type { CareerSuggestions } from "./features/careers/contract";
import { CharacterBuilder, NavigationLock, ProfileSummary, type ResumeImported } from "./features/character/CharacterBuilder";
import { CharacterProfile, emptyProfile, mergeResume } from "./features/character/model";
import { QuickStart, type QuickStartResult } from "./features/character/QuickStart";
import { JohnGuide } from "./features/guide/JohnGuide";
import { ModeSelect } from "./features/guide/ModeSelect";
import { RaceLine } from "./features/guide/RaceLine";
import { ChatDrawer } from "./features/pathways/ChatDrawer";
import { CheckInScreen, type SaveResult } from "./features/pathways/CheckInScreen";
import type { Grade, LifeStage, Living, Rating, StudyOption, Trail, TrailsRequest, TrailsResponse } from "./features/pathways/contract";
import { DestinationScreen } from "./features/pathways/DestinationScreen";
import { emptySession } from "./features/pathways/drafts";
import { usePlans, type Plans } from "./features/pathways/hooks";
import { buildProfileText, defaultYearsCompleted, FIELDS, formatSavedDate, loadUnitFor, parseSalary, pricedFor, profileSkills, SHORTLIST_MAX, toggleMilestone } from "./features/pathways/model";
import { RatingBadge } from "./features/pathways/parts";
import { PlanGate } from "./features/pathways/PlanGate";
import { PlanScreen } from "./features/pathways/PlanScreen";
import { listPlans, patchPlan, planFor, putCheckin, putPlan, removePlan, setActive, setProfile, type PlanFields, type PlanStore, type SavedCheckin, type SavedPlan } from "./features/pathways/storage";
import { TrailMapScreen } from "./features/pathways/TrailMapScreen";
import type { ProgressChoice } from "./features/pathways/TrailControls";
import { resolveRoute, useHashRoute, type RoutePath } from "./router";
import { emptySessionState, readSession, writeSession, type SessionState } from "./session";

// The four stages of the quest, in order: what the student does on each, and what they get for it.
const journey = [
  { label: "Destination", objective: "Choose the job you’re aiming for. Search, browse a field or take the survey.", reward: "Pay, entry schooling and outlook for every career" },
  { label: "Trail map", objective: "Compare the routes into that job side by side, then pick one.", reward: "Each route’s time, and its cost before aid" },
  { label: "Check-in", objective: "Bring the classes on offer this term.", reward: "Which classes build toward the job, and what to ask your school" },
  { label: "My plan", objective: "Collect your plan and bring it back every term.", reward: "Three next steps, every milestone, and who to ask" },
];
const NODE_ICONS = ["▲", "●■◆", "✎", "✓"];
type StageStatus = "cleared" | "current" | "locked";
const STATUS_TEXT: Record<StageStatus, string> = { cleared: "Cleared", current: "You are here", locked: "Locked" };

/** What each screen is called in the browser tab and when a screen reader announces a move. */
const TITLES: Record<RoutePath, string> = {
  "/": "Home", "/start": "Quick start", "/build": "About me", "/resume": "Quick start", "/character": "You’re all set",
  "/destination": "Choose your destination", "/trails": "Trail map", "/checkin": "Check-in", "/plan": "My plan",
  "/sources": "Data sources and credits", "/survey": "Career survey",
};
/** Screens that open a saved plan when reached directly, for example from a bookmark. */
const PLAN_ROUTES: readonly RoutePath[] = ["/trails", "/checkin", "/plan"];
/** Screens after Destination: "Ask about my plan" is in the header on each of them. */
const CHAT_ROUTES: readonly RoutePath[] = ["/trails", "/checkin", "/plan"];

type Destination = { soc: string; title: string };

function Brand({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button className="brand brand-button" type="button" disabled={disabled} onClick={onClick} aria-label="CareerQuest home">
      <span className="brand-mark" aria-hidden="true">CQ</span>
      <span>CareerQuest</span>
    </button>
  );
}

/** Where the full character builder ends: a plain confirmation, the summary, and the way on. */
function CharacterComplete({ profile, continueLabel, onEdit, onContinue }: { profile: CharacterProfile; continueLabel: string; onEdit: () => void; onContinue: () => void }) {
  const name = profile.name.trim();
  return <main id="main" className="character-select-page cq-all-set">
    <div className="cq-all-set-heading">
      <p className="kicker">About me · Confirmed</p>
      <h1>{name ? `You’re all set, ${name}.` : "You’re all set."}</h1>
      <p>This is what we’ll use to rank careers for you. You can change it at any time.</p>
    </div>
    <ProfileSummary profile={profile} />
    <div className="cq-all-set-actions">
      <button className="primary-button" type="button" onClick={onContinue}>{continueLabel} <span aria-hidden="true">→</span></button>
      <button className="pw-link" type="button" onClick={onEdit}>Edit</button>
    </div>
  </main>;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** On the home page: the saved plan the student was last working on, the way back into it, and their other plans. */
function WelcomeBack({ plan, others, name, onPlan, onCheckIn, onSwitch, onClear }: { plan: SavedPlan; others: SavedPlan[]; name: string; onPlan: () => void; onCheckIn: () => void; onSwitch: (soc: string) => void; onClear: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirming) keep.current?.focus(); }, [confirming]);
  useEffect(() => { setConfirming(false); }, [plan.soc]);
  const last = plan.checkins.length ? plan.checkins[plan.checkins.length - 1] : null;
  const losing = [
    plan.checkins.length ? `its ${plural(plan.checkins.length, "check-in")} (${plan.checkins.map((item) => item.term).join(", ")})` : "the trail you chose",
    ...(plan.milestones_done.length ? [`${plural(plan.milestones_done.length, "ticked milestone")}`] : []),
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
      <button className="primary-button" type="button" onClick={onPlan}>Open my plan <span aria-hidden="true">→</span></button>
      <button className="text-button" type="button" onClick={onCheckIn}>Start this term’s check-in</button>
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

/** The session fields a saved plan stands for. */
function planChoices(plan: SavedPlan, state: SessionState): Partial<SessionState> {
  const same = state.destination?.soc === plan.soc;
  return {
    destination: { soc: plan.soc, title: plan.title }, trailId: plan.trail_id, study: plan.study, living: plan.living,
    customTuition: plan.custom_tuition ?? null, grade: plan.grade ?? null, yearsChoice: plan.college_years_completed, creditsChoice: plan.credits_completed ?? null,
    prefs: { ...state.prefs, salary: plan.target_salary ? plan.target_salary.toLocaleString("en-US") : "" },
    // Work in progress on the same plan is kept; another plan starts clean.
    checkin: same ? state.checkin : emptySession(new Date(), loadUnitFor(plan.life_stage)),
    milestonesDone: plan.milestones_done, shortlist: plan.shortlist.length ? plan.shortlist : state.shortlist, doubts: false,
  };
}

/**
 * The session this tab starts with: what it had in progress, else what is remembered on this
 * device. A saved plan is opened when the address asks for one of its screens, or when a
 * returning student arrives at the bare address (`returning`): they land on My plan.
 */
function startState(stored: SessionState | null, store: PlanStore, path: RoutePath, returning: boolean): SessionState {
  const state = stored ?? { ...emptySessionState(), profile: store.profile ?? emptyProfile(), remember: Boolean(store.profile) };
  const active = planFor(store, store.active);
  return !state.destination && active && (returning || PLAN_ROUTES.includes(path)) ? { ...state, ...planChoices(active, state) } : state;
}

export function App() {
  const { path, lost, navigate } = useHashRoute();
  const plans = usePlans();
  const { store } = plans;
  const [navigationLocked, setNavigationLocked] = useState(false);
  // A student with a saved plan who opens the site (no screen in the address) lands on My plan.
  const [returning, setReturning] = useState(() => !window.location.hash && planFor(store, store.active) !== null);
  const [state, setState] = useState<SessionState>(() => startState(readSession(), store, path, returning));
  const [trailsData, setTrailsData] = useState<TrailsResponse | null>(null);
  const [notice, setNotice] = useState<{ path: RoutePath; text: string } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [startLine, setStartLine] = useState<Trail | null>(null);
  // What the last résumé import brought in, for the review that follows it. It lasts until that review ends.
  const [imported, setImported] = useState<ResumeImported | null>(null);
  useEffect(() => { writeSession(state); }, [state]);
  useEffect(() => {
    if (!returning) return;
    navigate("/plan", { replace: true });
    setReturning(false); // Resume once; later Home navigation must stay on Home.
  }, [returning, navigate]);
  const patch = useCallback((change: Partial<SessionState>) => setState((current) => ({ ...current, ...change })), []);

  const { profile, remember, survey, prefs, destination, study, living, customTuition, trailId, checkin, milestonesDone, shortlist } = state;
  const approved = profile.approval_status === "approved";
  const activePlan = planFor(store, store.active);
  const plan = planFor(store, destination?.soc);
  // "Doesn't apply to me" marks live with the saved plan. Kept here too for a browser that won't save one.
  const [unsavedSkips, setUnsavedSkips] = useState<string[]>([]);
  const milestonesSkipped = plan ? plan.milestones_skipped ?? [] : unsavedSkips;
  const lifeStage: LifeStage = profile.life_stage ?? plan?.life_stage ?? activePlan?.life_stage ?? "college";
  const inSchool = lifeStage === "high_school";
  const grade: Grade | null = inSchool ? state.grade : null;
  const yearsCompleted = inSchool ? 0 : state.yearsChoice ?? defaultYearsCompleted(lifeStage);
  const credits = inSchool ? null : state.creditsChoice;
  const targetSalary = parseSalary(prefs.salary);
  const skills = useMemo(() => profileSkills(profile), [profile]);
  const activeStudy: StudyOption = study === "my_school" && customTuition === null ? "public_in_state" : study;
  const priced = pricedFor({ study: activeStudy, living, lifeStage, grade, years: yearsCompleted, credits, customTuition });

  // ---- which screen: the one in the address bar, or the earliest step still to do
  // A résumé is uploaded in one place, the quick start: the old résumé address leads there.
  const startPath: RoutePath = returning && path === "/" && !lost ? "/plan" : path === "/resume" ? "/start" : path;
  const target = resolveRoute(startPath, { character: approved, destination: destination !== null, trail: trailId !== null, saved: activePlan !== null });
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
    document.title = view === "/" ? "CareerQuest — Pick a destination, see the way there" : `${TITLES[view]} · CareerQuest`;
    if (shown.current === view) return;
    shown.current = view;
    setChatOpen(false);
    window.scrollTo(0, 0);
    const heading = document.querySelector<HTMLElement>("main h1");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [view]);

  const go = (next: RoutePath) => {
    setNotice(null);
    if (state.doubts && next !== "/destination") patch({ doubts: false });
    navigate(next);
  };
  const openSurvey = () => { if (view !== "/survey") patch({ surveyReturn: view }); go("/survey"); };
  const openBuilder = (from: RoutePath) => { patch({ builderReturn: from === "/plan" ? "/plan" : "/destination", builderStep: 0 }); go("/build"); };

  // ---- saved plans
  const planFields = (rating: Rating): PlanFields | null => {
    if (!destination) return null;
    const fields: PlanFields = {
      soc: destination.soc, title: destination.title, trail_id: rating, study: activeStudy, living, life_stage: lifeStage,
      college_years_completed: yearsCompleted, milestones_done: milestonesDone, shortlist,
    };
    if (milestonesSkipped.length) fields.milestones_skipped = milestonesSkipped;
    if (targetSalary !== undefined) fields.target_salary = targetSalary;
    if (customTuition !== null) fields.custom_tuition = customTuition;
    if (grade !== null) fields.grade = grade;
    if (credits !== null) fields.credits_completed = credits;
    return fields;
  };
  const remembered = remember ? profile : null;
  const savePlan = (rating: Rating) => {
    const fields = planFields(rating);
    if (fields) plans.update((current) => putPlan(current, fields, remembered));
  };
  const useProfile = (confirmed: CharacterProfile) => {
    if (remember && activePlan) plans.update((current) => setProfile(current, confirmed));
  };
  const finishQuickStart = (result: QuickStartResult) => {
    patch({ profile: result.profile, builderDraft: null, grade: result.grade, yearsChoice: result.years, creditsChoice: result.credits });
    useProfile(result.profile);
    go("/destination");
  };
  // A résumé read on the quick start goes straight to review: the last step of the builder, with what was pulled out.
  const importResume = (resume: CharacterProfile, warnings: string[], suggestions: CareerSuggestions | null) => {
    const base = state.builderDraft ?? profile;
    const known: CharacterProfile = { ...base, name: base.name.trim() ? base.name : state.quick.name.trim().slice(0, 80), life_stage: base.life_stage ?? state.quick.stage };
    const merged = mergeResume(known, resume);
    setImported({ added: merged.added, omitted: merged.omitted, warnings, suggestions });
    patch({ builderDraft: merged.profile, builderStep: 3 });
    go("/build");
  };
  const confirmCharacter = (confirmed: CharacterProfile) => {
    setImported(null);
    patch({ profile: confirmed, builderDraft: null });
    useProfile(confirmed);
    go("/character");
  };
  const changeRemember = (value: boolean) => {
    patch({ remember: value });
    if (activePlan) plans.update((current) => setProfile(current, value ? profile : null));
  };
  // "Clear this draft" empties the builder's working copy. The confirmed character in use stays as it is.
  const clearDraft = () => patch({ builderDraft: emptyProfile(), builderStep: 0 });

  const chooseDestination = (card: Destination) => {
    if (destination?.soc !== card.soc) {
      // Another career is another plan: its own trail, check-ins and ticks. One saved earlier comes back as it was.
      const saved = planFor(store, card.soc);
      patch(saved ? planChoices(saved, state)
        : { destination: { soc: card.soc, title: card.title }, trailId: null, checkin: emptySession(new Date(), loadUnitFor(lifeStage)), milestonesDone: [], doubts: false });
      setTrailsData(null);
    }
    go("/trails");
  };
  const selectTrail = (rating: Rating) => patch(rating === trailId ? {} : { trailId: rating });
  const continueWithTrail = (chosen: Trail) => {
    selectTrail(chosen.id);
    savePlan(chosen.id);
    // Choosing a trail starts the plan: the student crosses the start line, then on to the first check-in.
    setStartLine(chosen);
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
  // A step is done, or it doesn't apply, or neither. Marking one clears the other; either can be undone.
  const markMilestones = (doneNext: string[], skippedNext: string[]) => {
    patch({ milestonesDone: doneNext });
    setUnsavedSkips(skippedNext);
    if (destination && plan) plans.update((current) => patchPlan(current, destination.soc, { milestones_done: doneNext, milestones_skipped: skippedNext }));
  };
  const tickMilestone = (id: string) => markMilestones(toggleMilestone(milestonesDone, id), milestonesSkipped.filter((item) => item !== id));
  const skipMilestone = (id: string) => markMilestones(milestonesDone.filter((item) => item !== id), toggleMilestone(milestonesSkipped, id));
  const changeShortlist = (next: string[]) => {
    patch({ shortlist: next });
    if (destination && plan) plans.update((current) => patchPlan(current, destination.soc, { shortlist: next }));
  };
  const resumePlan = (saved: SavedPlan, next: RoutePath) => {
    patch(planChoices(saved, state));
    if (destination?.soc !== saved.soc) setTrailsData(null);
    go(next);
  };
  const clearSavedPlan = (soc: string) => {
    const left = plans.update((current) => removePlan(current, soc));
    if (destination?.soc === soc) { patch({ destination: null, trailId: null, checkin: emptySession(), milestonesDone: [], doubts: false }); setTrailsData(null); }
    if (left && Object.keys(store.plans).length <= 1) patch({ remember: false });
    // The card may have gone: put focus where the student can carry on from.
    window.setTimeout(() => (document.querySelector<HTMLElement>("#pw-welcome-title") ?? document.querySelector<HTMLElement>("main h1"))?.focus(), 0);
  };
  const openMyPlan = () => {
    if (destination && trailId) go("/plan");
    else if (activePlan) resumePlan(activePlan, "/plan");
    else go(approved ? "/destination" : "/start");
  };
  const rememberLoaded = useCallback((data: TrailsResponse) => setTrailsData(data), []);
  const changeStudy = useCallback((next: StudyOption) => patch({ study: next }), [patch]);
  const changeLiving = useCallback((next: Living) => patch({ living: next }), [patch]);
  const changeTuition = useCallback((next: number | null) => patch({ customTuition: next }), [patch]);
  const changeProgress = useCallback((next: ProgressChoice) => patch({ yearsChoice: next.years, creditsChoice: next.credits }), [patch]);
  const changeCredits = (next: number | null) => patch(next === null ? { creditsChoice: null } : { creditsChoice: next, yearsChoice: Math.min(8, Math.floor(next / 30)) });
  const trailGone = useCallback(() => {
    patch({ trailId: null });
    navigate("/trails", { replace: true });
    setNotice({ path: "/trails", text: "The trail you saved isn’t offered for this career any more. Choose one of the trails below." });
  }, [patch, navigate]);

  const scrollToHow = () => document.querySelector("#how")?.scrollIntoView({ behavior: "smooth" });
  const hasPlan = (destination !== null && trailId !== null) || activePlan !== null;

  // ---- how far through the quest the student is, for the quest map and quest log
  const questPlan = plan ?? activePlan;
  const clearedStages = [
    destination !== null || activePlan !== null,
    trailId !== null || activePlan !== null,
    (questPlan?.checkins.length ?? 0) > 0,
    (questPlan?.milestones_done.length ?? 0) > 0,
  ];
  const currentStage = clearedStages.findIndex((cleared) => !cleared);
  const stageStatus = (index: number): StageStatus => clearedStages[index] ? "cleared" : index === currentStage ? "current" : "locked";
  const continueQuest = () => {
    if (currentStage === 0) go(approved ? "/destination" : "/start");
    else if (currentStage === 1 && destination) go("/trails");
    else if (currentStage === 2) { if (destination && trailId) go("/checkin"); else if (activePlan) resumePlan(activePlan, "/checkin"); else go("/destination"); }
    else openMyPlan();
  };
  const questButton = currentStage === 0 ? (approved ? "Start stage 1: choose a destination" : "Start stage 1: three quick questions")
    : currentStage === -1 ? "Open my plan" : `Continue stage ${currentStage + 1}: ${journey[currentStage].label}`;

  const landing = <main id="main">
        <section className="hero" id="top">
          <div className="eyebrow"><span /> A career advisor you can come back to</div>
          <h1>Pick a destination.<br /><em>See the way there.</em></h1>
          <p className="hero-copy">
            CareerQuest shows you jobs that could suit you, the routes into one with their time and price, which classes to take this term, and what to do next. It says where its numbers come from, and who to ask about the rest.
          </p>
          <ModeSelect modes={[
            { id: "path", icon: "mountain", title: "Plan a career path", who: "I have a job in mind, or want to browse", time: approved ? "Your character is ready" : "3 questions · about 1 min",
              detail: "Pick a job, then compare the routes into it with their time and price.", onStart: () => go(approved ? "/destination" : "/start") },
            { id: "direction", icon: "compass", title: "Find my direction", who: "I’m not sure what I want yet", time: "Short survey · about 7 min",
              detail: "Rate what you enjoy and get career fields worth exploring, with example jobs.", onStart: openSurvey },
          ]} />
          <button className="text-button ms-how" type="button" onClick={scrollToHow}>See how it works <span aria-hidden="true">↓</span></button>
          <p className="microcopy">No account · No resume needed · Your plan is kept in this browser only</p>
          <StorageNotes plans={plans} />
          {activePlan && <WelcomeBack plan={activePlan} others={listPlans(store).filter((item) => item.soc !== activePlan.soc)} name={store.profile?.name ?? ""}
            onPlan={() => resumePlan(activePlan, "/plan")} onCheckIn={() => resumePlan(activePlan, "/checkin")}
            onSwitch={(soc) => { plans.update((current) => setActive(current, soc)); }} onClear={() => clearSavedPlan(activePlan.soc)} />}

          <div className="mascot-invite">
            <JohnBusiness>{["No idea what you want to do? That’s a fine place to start.", "I’m John Business, your CareerQuest guide. I’ll be with you on every stage.", "Not sure yet? Choose Find my direction above. Know the job? Plan a career path."]}</JohnBusiness>
          </div>

          <div className="quest-card" aria-label="The four stages of CareerQuest">
            <div className="card-topline">
              <span>Quest map</span>
              <span className="status"><i /> About a minute to start</span>
            </div>
            <div className="path-map" aria-hidden="true">
              <div className="path-line" />
              {journey.map((item, index) => <div key={item.label} className={`node node-${["one", "two", "three", "four"][index]} is-${stageStatus(index)}`}>
                <span>{stageStatus(index) === "cleared" ? "✓" : NODE_ICONS[index]}</span><b>{item.label}</b><small>{STATUS_TEXT[stageStatus(index)]}</small>
              </div>)}
            </div>
            <div className="resource-strip">
              <span>Loot you leave with</span>
              <ul>
                <li>A destination</li><li>A route and its price</li><li>This term’s classes</li><li>Three next steps</li><li>Who to ask</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="journey-section" id="how">
          <div className="section-heading">
            <p className="kicker">How it works</p>
            <h2>Your quest, in four stages.</h2>
            <p>Clear each stage to open the next. Three quick questions get you to the start line, and your progress is kept in this browser.</p>
          </div>
          <ol className="journey-grid quest-log">
            {journey.map((item, index) => (
              <li key={item.label} className={`is-${stageStatus(index)}`}>
                <article aria-label={`Stage ${index + 1}, ${item.label}: ${STATUS_TEXT[stageStatus(index)]}`}>
                  <div className="stage-top"><span className="step-number">Stage {index + 1}</span><span className="stage-status">{STATUS_TEXT[stageStatus(index)]}</span></div>
                  <h3>{item.label}</h3>
                  <p className="stage-objective">{item.objective}</p>
                  <p className="stage-reward"><span>Reward</span>{item.reward}</p>
                </article>
              </li>
            ))}
          </ol>
          <div className="quest-continue"><button className="primary-button" type="button" onClick={continueQuest}>{questButton} <span aria-hidden="true">→</span></button></div>
        </section>

        <section className="trust-section" id="trust">
          <div>
            <p className="kicker">Honest by design</p>
            <h2>Guidance with guardrails.</h2>
          </div>
          <div className="trust-points">
            <p><strong>Numbers come from data.</strong> Pay and outlook are from the U.S. Bureau of Labor Statistics and prices are published sticker prices. The language model never writes a number.</p>
            <p><strong>It works with the model off.</strong> Every answer has a version built from your plan’s facts, and each one says who wrote it.</p>
            <p><strong>We say what we can’t see.</strong> Your school’s rules, your grades and your aid. Where they matter you get the question to ask, and who to ask.</p>
            <p><strong>Your plan stays with you.</strong> It is kept in this browser only. Nothing is stored on a server.</p>
          </div>
        </section>
      </main>;

  const screen = (): ReactNode => {
    if (view === "/sources") return <Sources onBack={() => go("/")} />;
    if (view === "/survey") {
      return <Survey state={survey} onChange={(next) => patch({ survey: next })} onExit={() => go(state.surveyReturn)} onChoose={(career, job) => {
        const field = FIELDS.find((item) => item === career);
        // An example job searches every field by its title: a job can sit in another field's
        // occupation codes (a training specialist is a business code, for example).
        if (job) patch({ selectedCareer: career, prefs: { ...prefs, field: null, query: job } });
        else patch(field ? { selectedCareer: career, prefs: { ...prefs, field, query: "" } } : { selectedCareer: career });
        go(approved || hasPlan ? "/destination" : "/start");
      }} profile={{ profile_text: buildProfileText(profile), skills }} onNarrow={(career, socs) => {
        // The liked careers become the compare shortlist, and Destination opens in the best-liked field.
        const field = FIELDS.find((item) => item === career) ?? null;
        const next = socs.slice(0, SHORTLIST_MAX);
        patch({ selectedCareer: career, prefs: { ...prefs, field, query: "" }, shortlist: next });
        if (destination && plan) plans.update((current) => patchPlan(current, destination.soc, { shortlist: next }));
        go(approved || hasPlan ? "/destination" : "/start");
      }} />;
    }
    if (view === "/start") {
      return <QuickStart profile={profile} draft={state.quick} onDraft={(quick) => patch({ quick })} onDone={finishQuickStart}
        onResumeImport={importResume} hasResume={(state.builderDraft ?? profile).entries.some((entry) => entry.source === "resume")}
        onBack={() => go("/")} />;
    }
    if (view === "/character" && approved) {
      return <CharacterComplete profile={profile} continueLabel={state.builderReturn === "/plan" && hasPlan ? "Back to my plan" : "Choose a destination"}
        onEdit={() => { patch({ builderStep: 3 }); go("/build"); }} onContinue={() => go(state.builderReturn)} />;
    }
    if (view === "/build") {
      return <CharacterBuilder profile={state.builderDraft ?? profile} step={state.builderStep} imported={imported} onChange={(next) => patch({ builderDraft: next })}
        onStep={(step) => patch({ builderStep: step })} onBack={() => { setImported(null); go(approved || hasPlan ? state.builderReturn : "/start"); }} onApprove={confirmCharacter}
        onReset={() => { setImported(null); clearDraft(); }} onReplaceResume={() => go("/start")} />;
    }
    if (view === "/destination") {
      const back = hasPlan ? { label: "← Back to my plan", open: openMyPlan } : { label: "← Back home", open: () => go("/") };
      return <DestinationScreen profile={profile} survey={survey.result} prefs={prefs} onPrefs={(next) => patch({ prefs: next })} selectedSoc={destination?.soc ?? null}
        shortlist={shortlist} onShortlist={changeShortlist} pinned={state.doubts && destination ? destination : null}
        compareBase={{ life_stage: lifeStage, college_years_completed: yearsCompleted, living, custom_tuition: customTuition, grade }} study={activeStudy} pricedFor={priced}
        remember={remember} onRemember={changeRemember} backLabel={back.label} onBack={back.open} onOpenSurvey={openSurvey} onAddMore={() => openBuilder("/destination")}
        onContinue={chooseDestination} onKeepPlan={openMyPlan} />;
    }
    if (view === "/" || !destination) return landing;
    if (view === "/trails" || !trailId) {
      return <TrailMapScreen soc={destination.soc} title={destination.title} lifeStage={lifeStage} grade={grade} skills={skills} goal={profile.goal}
        targetSalary={targetSalary} study={activeStudy} living={living} customTuition={customTuition} yearsCompleted={yearsCompleted} credits={credits}
        selectedTrail={trailId} preference={state.preference} onPreference={(next) => patch({ preference: next })}
        cached={trailsData} onLoaded={rememberLoaded} onStudy={changeStudy} onLiving={changeLiving} onCustomTuition={changeTuition} onProgress={changeProgress}
        onGrade={(next) => patch({ grade: next })} onSelectTrail={selectTrail} onSwitchDestination={chooseDestination}
        onBack={() => go("/destination")} onContinue={continueWithTrail} onPlan={plan && trailId ? () => { savePlan(trailId); go("/plan"); } : null} />;
    }
    const request: TrailsRequest = { soc: destination.soc, life_stage: lifeStage, college_years_completed: yearsCompleted, living };
    if (targetSalary !== undefined) request.target_salary = targetSalary;
    if (customTuition !== null) request.custom_tuition = customTuition;
    if (grade !== null) request.grade = grade;
    return <PlanGate request={request} title={destination.title} trailId={trailId} cached={trailsData} onLoaded={rememberLoaded} onTrailGone={trailGone}
      onPickAnother={() => go("/destination")} onHome={() => go("/")}>{(data, trail) => {
        if (view === "/checkin") {
          return <CheckInScreen soc={destination.soc} title={data.occupation.title} lifeStage={lifeStage} trail={trail} skills={skills}
            history={plan ? plan.checkins : []} session={checkin} onSession={(next) => patch({ checkin: next })} onSaveCheckin={saveCheckin}
            milestonesDone={milestonesDone} onToggleMilestone={tickMilestone} yearsCompleted={yearsCompleted} credits={credits} onCredits={changeCredits}
            onBack={() => go("/trails")} onPlan={() => go("/plan")} />;
        }
        return <PlanScreen data={data} trail={trail} studentName={profile.name.trim()} study={activeStudy} pricedFor={priced} done={milestonesDone} onToggle={tickMilestone}
          checkins={plan ? plan.checkins : []} asks={checkin.advice ? checkin.advice.ask : []} saved={plan !== null}
          onCheckIn={() => go("/checkin")} onDoubts={() => { patch({ doubts: true }); setNotice(null); navigate("/destination"); }} onTrailMap={() => go("/trails")}
          onAddMore={() => openBuilder("/plan")} onHome={() => go("/")} credits={credits} lifeStage={lifeStage}
          skipped={milestonesSkipped} onSkip={skipMilestone} />;
      }}</PlanGate>;
  };

  const chatAvailable = CHAT_ROUTES.includes(view) && destination !== null;
  const exploring = state.selectedCareer && (view === "/start" || (view === "/destination" && prefs.field === state.selectedCareer));

  return (
    <NavigationLock.Provider value={setNavigationLocked}><div className="site-shell">
      <header className="topbar">
        <Brand onClick={() => go("/")} disabled={navigationLocked} />
        <nav aria-label="Primary navigation">
          {view === "/" && <a href="#how">How it works</a>}
          {view === "/" && <a href="#trust">Privacy</a>}
          {chatAvailable
            ? <button className="text-button cq-ask-button" type="button" aria-haspopup="dialog" aria-expanded={chatOpen} onClick={() => setChatOpen(true)}>Ask about my plan</button>
            : <button className="text-button" type="button" disabled={navigationLocked} onClick={openSurvey}>Career survey</button>}
          {hasPlan && view !== "/plan" && <button className="nav-cta" type="button" disabled={navigationLocked} onClick={openMyPlan}>My plan</button>}
          {!hasPlan && !approved && view !== "/start" && <button className="nav-cta" type="button" disabled={navigationLocked} onClick={() => go("/start")}>Get started</button>}
        </nav>
      </header>

      {/* Read out by screen readers when the screen changes. Focus also moves to the new heading. */}
      <p className="visually-hidden" aria-live="polite">{`${TITLES[view]} screen.${shownNotice ? ` ${shownNotice}` : ""}`}</p>
      {shownNotice && <p className="pw-redirect">{shownNotice}</p>}
      {exploring && <aside className="survey-selection"><strong>Exploring {state.selectedCareer}.</strong> Your destination list starts in this field. You can still choose any direction. <button className="text-button" onClick={openSurvey} disabled={navigationLocked}>Review survey</button></aside>}
      {screen()}
      {startLine && destination && <RaceLine kind="start" career={destination.title} trail={startLine.name}
        onCross={() => { setStartLine(null); go("/checkin"); }} onHome={() => { setStartLine(null); go("/"); }} onClose={() => setStartLine(null)} />}
      {/* John has nothing to say on the home page or the survey, where he is part of the page; reaching home starts his lines afresh. */}
      <JohnGuide path={view} context={{ name: profile.name.trim(), destination: destination?.title ?? null }} />

      <footer>
        <span>CareerQuest</span>
        <p>Educational guidance, not a guarantee of career outcomes.</p>
        <button className="text-button" type="button" disabled={navigationLocked} onClick={() => go("/sources")}>Data sources and credits</button>
      </footer>
      {chatOpen && chatAvailable && destination && <ChatDrawer onClose={() => setChatOpen(false)} context={{
        soc: destination.soc, title: destination.title, lifeStage, grade, yearsCompleted, targetSalary, study: activeStudy, living, customTuition, trailId,
        checkins: plan ? plan.checkins : [],
      }} />}
    </div></NavigationLock.Provider>
  );
}
