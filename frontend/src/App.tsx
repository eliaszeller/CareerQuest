import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Survey, JohnBusiness, emptySurvey } from "./features/survey/Survey";
import { RetroLandscape, JohnToken } from "./features/roadmap/RetroLandscape";
import { buildMilestones } from "./features/roadmap/model";
import { useSkillGaps } from "./features/careers/useSkillGaps";
import { Sources } from "./features/careers/Sources";
import { CharacterBuilder, NavigationLock, ProfileSummary } from "./features/character/CharacterBuilder";
import { CharacterProfile, emptyProfile, toJourneyProfile } from "./features/character/model";
import { AdvisorSheet } from "./features/pathways/AdvisorSheet";
import { CheckInScreen, emptySession, type CheckinSession } from "./features/pathways/CheckInScreen";
import type { DestinationCard, Field, LifeStage, Rating, StudyOption, Trail, TrailsResponse } from "./features/pathways/contract";
import { defaultPrefs, DestinationScreen, type DestinationPrefs } from "./features/pathways/DestinationScreen";
import { defaultYearsCompleted, FIELDS, formatSavedDate, parseSalary, profileSkills, RATINGS, toPathChoice, toQuestPlan, type PathChoice, type QuestPlan } from "./features/pathways/model";
import { PathwayProgress, RatingBadge, RememberMe } from "./features/pathways/parts";
import { clearPlan, loadPlan, savePlan, withCheckin, withProfile, type SavedCheckin, type SavedPlan } from "./features/pathways/storage";
import { TrailMapScreen } from "./features/pathways/TrailMapScreen";

const journey = [
  { number: "01", label: "Build", text: "Turn your experiences, interests, and goals into an editable character." },
  { number: "02", label: "Explore", text: "See careers that suit you, with real pay, entry education, and outlook." },
  { number: "03", label: "Choose", text: "Compare the trails to one career by pace, time, and cost—including lower-cost routes." },
  { number: "04", label: "Act", text: "Check in each semester for what to take next, and leave with a 90-day roadmap." },
];

type View = "sources" | "survey" | "landing" | "onboarding" | "manual" | "resume" | "character" | "destination" | "trails" | "checkin" | "sheet" | "simulation" | "roadmap";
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
    <section className="roadmap-brief"><div><p className="kicker">The mission</p><h2>Build evidence. Make a decision.</h2><p>Each checkpoint has a concrete deliverable. Mark an action complete when you have the evidence described below. These 90 days are for preparation and exploration; qualifying for {plan.role} may take longer.</p></div><div><strong>Planning constraints</strong><p>Budget: {plan.budget}<br/>Longer-term horizon: {plan.horizon}<br/>Priorities: {plan.priorities.join(" · ") || "Still exploring"}</p><small>Checked actions stay while you navigate this page. Print a copy before refreshing.</small></div></section>
    <section className="roadmap-timeline">{milestones.map((phase,index)=><article id={`milestone-${index}`} key={phase.phase} tabIndex={-1}><div className="checkpoint-title"><span className="timeline-marker">{cleared[index] ? "★" : index+1}</span><p>{phase.phase}</p><span className="checkpoint-state">{cleared[index] ? "Complete" : "In progress"}</span></div><h2>{phase.title}</h2><p className="checkpoint-reward">Deliverable: {phase.reward}</p><div>{phase.items.map((item,task)=>{const id=`${index}-${task}`;return <label key={id} className={done.includes(id) ? "complete" : ""}><input type="checkbox" checked={done.includes(id)} onChange={()=>toggle(id)}/><span><strong>{item.title}</strong><small>{item.proof}</small></span></label>;})}</div></article>)}</section>
    <div className="quest-footer"><button className="text-button" onClick={onBack}>← Back to check-in</button><button className="primary-button" onClick={()=>window.print()}>Print my roadmap</button></div>
  </main>;
}

function Onboarding({ view, onBack, onSelect, resumeResult, remember, onRemember, onUseCharacter, profile, builderStep, onProfileChange, onBuilderStep, onApprove, onReset }: { view: View; onBack: () => void; onSelect: (view: View) => void; resumeResult: ResumeResult | null; remember: boolean; onRemember: (remember: boolean) => void; onUseCharacter: () => void; profile: CharacterProfile; builderStep: number; onProfileChange: (profile: CharacterProfile) => void; onBuilderStep: (step: number) => void; onApprove: (profile: CharacterProfile) => void; onReset: () => void }) {
  if (view === "character" && resumeResult) {
    return <CharacterComplete result={resumeResult} profile={profile} remember={remember} onRemember={onRemember} onEdit={() => { onBuilderStep(3); onSelect("manual"); }} onUseCharacter={onUseCharacter} />;
  }
  if (view === "manual" || view === "resume") {
    return <CharacterBuilder profile={profile} step={builderStep} resumeFirst={view === "resume"} onChange={onProfileChange} onStep={onBuilderStep} onBack={() => onSelect("onboarding")} onApprove={onApprove} onReset={onReset} />;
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
        <button className="method-card manual-card" type="button" onClick={() => onSelect("manual")}>
          <span className="method-icon" aria-hidden="true">✦</span>
          <span className="method-label">Recommended</span>
          <strong>Build my character</strong>
          <span>Answer a few guided questions about your experience, interests, priorities, and goals.</span>
          <i>About 5 minutes →</i>
        </button>
        <button className="method-card resume-card" type="button" onClick={() => { onBuilderStep(0); onSelect("resume"); }}>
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

function WelcomeBack({ plan, onCheckIn, onTrailMap, onClear }: { plan: SavedPlan; onCheckIn: () => void; onTrailMap: () => void; onClear: () => void }) {
  const last = plan.checkins.length ? plan.checkins[plan.checkins.length - 1] : null;
  return <section className="pw-welcome" aria-labelledby="pw-welcome-title">
    <div>
      <p className="kicker">Saved on this device</p>
      <h2 id="pw-welcome-title">Welcome back{plan.profile?.name ? `, ${plan.profile.name}` : ""}.</h2>
      <p>Your summit is <strong>{plan.title}</strong>, by the <RatingBadge rating={plan.trail_id} /> trail.{" "}
        {last ? `Last check-in: ${last.term}, saved ${formatSavedDate(last.saved_at)}.` : `Plan saved ${formatSavedDate(plan.saved_at)}. No check-ins yet.`}</p>
    </div>
    <div className="pw-welcome-actions">
      <button className="primary-button" type="button" onClick={onCheckIn}>Start this semester’s check-in <span aria-hidden="true">→</span></button>
      <button className="text-button" type="button" onClick={onTrailMap}>See my trail map</button>
      <button className="pw-link" type="button" onClick={onClear}>Clear my saved plan</button>
    </div>
  </section>;
}

export function App() {
  const [navigationLocked, setNavigationLocked] = useState(false);
  const [view, setView] = useState<View>("landing");
  const [survey, setSurvey] = useState(emptySurvey);
  const [surveyReturn, setSurveyReturn] = useState<View>("landing");
  const [selectedCareer, setSelectedCareer] = useState<string | null>(null);
  const openSurvey = () => { if (view !== "survey") setSurveyReturn(view); setView("survey"); window.scrollTo(0, 0); };
  // The saved plan is read once. A remembered profile comes back with it.
  const [savedPlan, setSavedPlan] = useState<SavedPlan | null>(loadPlan);
  const [remember, setRemember] = useState(() => Boolean(savedPlan?.profile));
  const [profile, setProfile] = useState<CharacterProfile>(() => savedPlan?.profile ?? emptyProfile());
  const [builderStep, setBuilderStep] = useState(0);
  const resumeResult = profile.approval_status === "approved" ? toJourneyProfile(profile) : null;
  const profileIsSaved = remember && savedPlan?.profile !== undefined && JSON.stringify(savedPlan.profile) === JSON.stringify(profile);
  useEffect(() => {
    const hasDraft = Boolean(profile.name || profile.life_stage || profile.goal || profile.entries.length) && !profileIsSaved;
    if (!hasDraft && !Object.keys(survey.answers).length) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [profile, survey.answers, profileIsSaved]);

  const [prefs, setPrefs] = useState<DestinationPrefs>(defaultPrefs);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [study, setStudy] = useState<StudyOption>("public_in_state");
  const [yearsChoice, setYearsChoice] = useState<number | null>(null);
  const [trailId, setTrailId] = useState<Rating | null>(null);
  const [trailsData, setTrailsData] = useState<TrailsResponse | null>(null);
  const [session, setSession] = useState<CheckinSession>(emptySession);
  const [roadmapDone, setRoadmapDone] = useState<string[]>([]);

  const lifeStage: LifeStage = profile.life_stage ?? savedPlan?.life_stage ?? "college";
  const yearsCompleted = yearsChoice ?? defaultYearsCompleted(lifeStage);
  const targetSalary = parseSalary(prefs.salary);
  const skills = useMemo(() => profileSkills(profile), [profile]);
  const trail: Trail | null = destination && trailId && trailsData?.occupation.soc === destination.soc
    ? trailsData.trails.find((item) => item.id === trailId) ?? null : null;
  const questPlan: QuestPlan | null = destination && trailId ? toQuestPlan(destination.title, trail, study, targetSalary, prefs.priorities) : null;
  const pathChoice: PathChoice | null = trailId ? toPathChoice(trailId, trail) : null;

  const go = (next: View) => { setView(next); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const showLanding = () => go("landing");
  const showOnboarding = () => go("onboarding");

  /** Write the plan to this browser (or remove it) and keep our copy in step. */
  const persist = (plan: SavedPlan | null): boolean => {
    setSavedPlan(plan);
    if (!plan) { clearPlan(); return true; }
    return savePlan(plan);
  };
  const currentPlan = (rating: Rating): SavedPlan | null => {
    if (!destination) return null;
    const plan: SavedPlan = {
      version: 1, saved_at: new Date().toISOString(), soc: destination.soc, title: destination.title, trail_id: rating, study,
      life_stage: lifeStage, college_years_completed: yearsCompleted, checkins: savedPlan ? savedPlan.checkins : [],
    };
    if (targetSalary !== undefined) plan.target_salary = targetSalary;
    return withProfile(plan, remember ? profile : null);
  };

  const completeResumeCharacter = (confirmed: CharacterProfile) => {
    setProfile(confirmed);
    if (remember && savedPlan) persist(withProfile(savedPlan, confirmed));
    go("character");
  };
  const changeRemember = (value: boolean) => {
    setRemember(value);
    if (savedPlan) persist(withProfile(savedPlan, value ? profile : null));
  };
  const resetCharacter = () => {
    setProfile(emptyProfile()); setBuilderStep(0);
    setDestination(null); setTrailId(null); setTrailsData(null); setRoadmapDone([]);
    setRemember(false);
    if (savedPlan?.profile) persist(withProfile(savedPlan, null));
  };

  const chooseDestination = (card: DestinationCard | Destination) => {
    if (destination?.soc !== card.soc) { setTrailId(null); setTrailsData(null); setRoadmapDone([]); setSession(emptySession()); }
    setDestination({ soc: card.soc, title: card.title });
    go("trails");
  };
  const selectTrail = (rating: Rating) => {
    if (rating !== trailId) setRoadmapDone([]);
    setTrailId(rating);
  };
  const continueWithTrail = (chosen: Trail) => {
    selectTrail(chosen.id);
    const plan = currentPlan(chosen.id);
    if (plan) persist(plan);
    go("checkin");
  };
  const saveCheckin = (checkin: SavedCheckin): boolean => {
    const base = savedPlan ?? (trailId ? currentPlan(trailId) : null);
    return base ? persist(withCheckin(base, checkin)) : false;
  };
  const resumePlan = (plan: SavedPlan, next: View) => {
    setDestination({ soc: plan.soc, title: plan.title });
    setTrailId(plan.trail_id); setStudy(plan.study); setYearsChoice(plan.college_years_completed);
    setPrefs((current) => ({ ...current, salary: plan.target_salary ? plan.target_salary.toLocaleString("en-US") : "" }));
    setTrailsData(null); setSession(emptySession()); setRoadmapDone([]);
    go(next);
  };
  const clearSavedPlan = () => { persist(null); setRemember(false); };
  const rememberLoaded = useCallback((data: TrailsResponse) => setTrailsData(data), []);
  const changeStudy = useCallback((next: StudyOption) => setStudy(next), []);

  const journeyView = (): ReactNode => {
    const journey = toJourneyProfile(profile);
    const backToStart = profile.approval_status === "approved" ? { label: "← Back to character", view: "character" as View } : { label: "← Back home", view: "landing" as View };
    const destinationScreen = <DestinationScreen profile={profile} survey={survey.result} prefs={prefs} onPrefs={setPrefs} selectedSoc={destination?.soc ?? null}
      remember={remember} onRemember={changeRemember} backLabel={backToStart.label} onBack={() => go(backToStart.view)} onOpenSurvey={openSurvey} onContinue={chooseDestination} />;
    if (view === "destination" || !destination) return destinationScreen;
    const trailMap = <TrailMapScreen soc={destination.soc} title={destination.title} lifeStage={lifeStage} skills={skills} goal={profile.goal} priorities={prefs.priorities}
      targetSalary={targetSalary} study={study} yearsCompleted={yearsCompleted} selectedTrail={trailId} cached={trailsData} onLoaded={rememberLoaded}
      onStudy={changeStudy} onYears={setYearsChoice} onSelectTrail={selectTrail} onSwitchDestination={chooseDestination}
      onBack={() => go("destination")} onContinue={continueWithTrail} onSimulation={(chosen) => { selectTrail(chosen.id); go("simulation"); }} />;
    if (view === "trails" || !trailId || !questPlan || !pathChoice) return trailMap;
    if (view === "checkin") {
      return <CheckInScreen soc={destination.soc} title={destination.title} trailRating={trailId} trailName={trail ? trail.name : `${RATINGS[trailId].label} trail`} skills={skills}
        history={savedPlan ? savedPlan.checkins : []} session={session} onSession={setSession} onSaveCheckin={saveCheckin}
        onBack={() => go("trails")} onSheet={() => go("sheet")} onRoadmap={() => go("roadmap")} />;
    }
    if (view === "sheet") {
      return <AdvisorSheet soc={destination.soc} title={destination.title} studentName={profile.name.trim()} lifeStage={lifeStage} yearsCompleted={yearsCompleted}
        targetSalary={targetSalary} study={study} trailId={trailId} cached={trailsData} onLoaded={rememberLoaded} session={session}
        lastSaved={savedPlan && savedPlan.checkins.length ? savedPlan.checkins[savedPlan.checkins.length - 1] : null} onBack={() => go("checkin")} />;
    }
    if (view === "simulation") {
      return <SimulationScreen result={journey} plan={questPlan} path={pathChoice} onBack={() => go("trails")} onRoadmap={() => go("roadmap")} />;
    }
    return <RoadmapScreen profile={{ ...profile, life_stage: lifeStage }} done={roadmapDone} setDone={setRoadmapDone} result={journey} plan={questPlan} path={pathChoice} onBack={() => go("checkin")} />;
  };
  const inJourney = view === "destination" || view === "trails" || view === "checkin" || view === "sheet" || view === "simulation" || view === "roadmap";

  const scrollToHow = () => document.querySelector("#how")?.scrollIntoView({ behavior: "smooth" });

  return (
    <NavigationLock.Provider value={setNavigationLocked}><div className="site-shell">
      <header className="topbar">
        <Brand onClick={showLanding} disabled={navigationLocked} />
        <nav aria-label="Primary navigation">
          {view === "landing" && <a href="#how">How it works</a>}
          {view === "landing" && <a href="#trust">Privacy</a>}
          <button className="text-button" type="button" disabled={navigationLocked} onClick={openSurvey}>Career survey</button>
          <button className="nav-cta" type="button" disabled={navigationLocked} onClick={showOnboarding}>Start your quest</button>
        </nav>
      </header>

      {selectedCareer && view !== "survey" && view !== "sheet" && <aside className="survey-selection"><strong>Exploring {selectedCareer}.</strong> Your destination list will start in this field. You can still choose any direction. <button className="text-button" onClick={openSurvey} disabled={navigationLocked}>Review survey</button></aside>}
      {view === "sources" ? <Sources onBack={showLanding} />
        : view === "survey" ? <Survey state={survey} onChange={setSurvey} onExit={() => setView(surveyReturn)} onChoose={career => {
          setSelectedCareer(career);
          if ((FIELDS as readonly string[]).includes(career)) setPrefs((current) => ({ ...current, field: career as Field, mode: "idea" }));
          setView(profile.approval_status === "approved" ? "character" : "onboarding"); window.scrollTo(0, 0);
        }} />
        : inJourney ? journeyView()
        : view !== "landing" ? <Onboarding view={view} onBack={showLanding} onSelect={setView} resumeResult={resumeResult} remember={remember} onRemember={changeRemember} onUseCharacter={() => go("destination")} profile={profile} builderStep={builderStep} onProfileChange={setProfile} onBuilderStep={setBuilderStep} onApprove={completeResumeCharacter} onReset={resetCharacter} />
        : <main id="main">
        <section className="hero" id="top">
          <div className="eyebrow"><span /> Your career is not a straight line</div>
          <h1>Build your character.<br /><em>Explore your future.</em></h1>
          <p className="hero-copy">
            Turn what you know about yourself into career paths you can compare, test, and act on—without pretending anyone can predict your future.
          </p>
          <div className="hero-actions">
            <button className="primary-button" type="button" onClick={showOnboarding}>Build my character <span aria-hidden="true">→</span></button>
            <button className="text-button" type="button" onClick={scrollToHow}>See how it works <span aria-hidden="true">↓</span></button>
          </div>
          <p className="microcopy">No account required · Drafts clear when you refresh · Once you choose a trail, your plan is kept in this browser only</p>
          {savedPlan && <WelcomeBack plan={savedPlan} onCheckIn={() => resumePlan(savedPlan, "checkin")} onTrailMap={() => resumePlan(savedPlan, "trails")} onClear={clearSavedPlan} />}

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
      </main>}

      <footer>
        <span>CareerQuest</span>
        <p>Educational guidance, not a guarantee of career outcomes.</p>
        <button className="text-button" type="button" disabled={navigationLocked} onClick={() => { setView("sources"); window.scrollTo(0, 0); }}>Data sources and credits</button>
      </footer>
    </div></NavigationLock.Provider>
  );
}
