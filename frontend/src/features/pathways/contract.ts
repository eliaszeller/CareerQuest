// Generated from backend/app/schemas/pathways.py. Do not edit by hand.
// Regenerate: python scripts/export_pathways_contract.py (from backend).
export type EducationLevel = "none" | "high_school" | "certificate" | "some_college" | "associate" | "bachelors" | "masters" | "doctoral_professional";

export type Rating = "green" | "blue" | "black";

export type StudyOption = "community_college_start" | "public_in_state" | "public_out_of_state" | "private_nonprofit" | "my_school";

export type Living = "campus" | "home";

export type Field = "Healthcare" | "Business" | "Education" | "Military" | "Law" | "Trades" | "Political" | "Technology" | "Engineering" | "Science" | "Arts";

export type AdvisorPreference = "easiest" | "cheapest" | "fastest" | "balanced";

export type Verdict = "required" | "priority" | "good" | "optional";

export type AdvisorFact = {
  id: string;
  text: string;
};

export type AdvisorPoint = {
  text: string;
  facts: Array<string>;
};

export type AdvisorRequest = {
  soc: string;
  life_stage: LifeStage;
  college_years_completed?: number | null;
  target_salary?: number | null;
  study: StudyOption;
  preference: AdvisorPreference;
  priorities?: Array<string>;
  skills?: Array<string>;
  living?: Living;
  custom_tuition?: number | null;
  grade?: Grade | null; // HAND-ADDED (Part 2)
};

export type AdvisorResponse = {
  recommended_trail: Rating;
  points: Array<AdvisorPoint>;
  facts: Array<AdvisorFact>;
  generated_by: "model" | "template";
  model: string | null;
};

export type Course = {
  id: string;
  code: string | null;
  title: string;
  credits: number | null;
  details: string | null;
  required: boolean;
};

export type CourseAdvice = {
  picks: Array<CoursePick>;
  schedule: CourseSchedule;
  ask: Array<Ask>; // HAND-ADDED (Part 2): replaces advisor_questions: Array<string>
  cautions: Array<string>;
  generated_by: "model" | "template";
  model: string | null;
};

export type CourseAdviceRequest = {
  soc: string;
  trail_rating?: Rating | null;
  term: string;
  courses: Array<Course>;
  completed?: Array<string>;
  load: number; // HAND-ADDED (Part 2): replaces load_credits
  load_unit: LoadUnit; // HAND-ADDED (Part 2)
  life_stage?: LifeStage; // HAND-ADDED (Part 2)
  skills?: Array<string>;
};

export type CourseList = {
  courses: Array<Course>;
  method: "vision_model" | "text_model" | "pattern";
  warnings: Array<string>;
  dropped: number;
};

export type CoursePick = {
  id: string;
  verdict: Verdict;
  reason: string;
  builds: Array<string>;
};

export type CourseSchedule = {
  ids: Array<string>;
  credits: number | null;
  note: string;
  skipped: Array<SkippedCourse>;
};

export type DataSource = {
  name: string;
  version: string;
  license: string;
  license_url: string;
  attribution: string;
};

export type DestinationCard = {
  soc: string;
  title: string;
  summary: string;
  education: Education;
  pay: Pay | null;
  outlook: Outlook | null;
  fit: Fit;
  salary_check: SalaryCheck | null;
  over_limit: boolean;
};

export type DestinationsRequest = {
  query?: string | null;
  field?: Field | null;
  profile_text?: string | null;
  skills?: Array<string>;
  survey_scores?: { [key: string]: number } | null;
  target_salary?: number | null;
  max_education?: EducationLevel | null;
  limit?: number | null;
};

export type DestinationsResponse = {
  results: Array<DestinationCard>;
  generic: boolean;
  note: string;
  source: DataSource;
};

export type Education = {
  level: EducationLevel;
  label: string;
  source: "bls" | "job_zone" | "override";
};

export type Fit = {
  score: number;
  reasons: Array<string>;
};

export type LifeStage = "high_school" | "college" | "graduate_or_professional" | "workforce";

export type Money = {
  low: number;
  high: number;
};

export type Outlook = {
  growth_pct: number;
  annual_openings: number;
  label: string;
};

export type Pay = {
  p10: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  p90: number | null;
  top_coded: boolean;
  source: "bls" | "postings";
  year: number | null;
};

export type ReadTextRequest = {
  text: string;
  life_stage?: LifeStage; // HAND-ADDED (Part 2)
};

export type SalaryCheck = {
  status: "lower" | "typical" | "above_typical" | "top_tenth" | "beyond" | "unknown";
  note: string;
};

export type SkippedCourse = {
  id: string;
  why: string;
};

export type Stage = {
  kind: "school" | "training" | "work" | "exam" | "licence" | "application";
  label: string;
  years: Years;
  paid: boolean;
  note: string | null;
};

export type Trail = {
  id: Rating;
  rating: Rating;
  name: string;
  tagline: string;
  generic: boolean;
  stages: Array<Stage>;
  years_to_start: Years;
  years_to_full_pay: Years | null;
  effort_rank: number;
  workload: string;
  pros: Array<string>;
  cons: Array<string>;
  best_for: string;
  costs: Array<TrailCost>;
  credits_total: number | null; // HAND-ADDED (Part 2)
  credits_per_term: number | null; // HAND-ADDED (Part 2)
  milestones: Array<Milestone>; // HAND-ADDED (Part 2)
};

export type TrailCost = {
  study: StudyOption;
  label: string;
  tuition: Money;
  living: Money;
  living_counted: boolean;
  estimate: boolean;
  note: string | null;
};

export type TrailsRequest = {
  soc: string;
  life_stage: LifeStage;
  college_years_completed?: number | null;
  target_salary?: number | null;
  living?: Living;
  custom_tuition?: number | null;
  grade?: Grade | null; // HAND-ADDED (Part 2)
};

export type TrailsResponse = {
  occupation: DestinationCard;
  trails: Array<Trail>;
  higher_runs: Array<DestinationCard>;
  assumptions: Array<string>;
  sources: Array<DataSource>;
  about: AboutJob; // HAND-ADDED (Part 2)
};

export type Years = {
  low: number;
  high: number;
};

// ---------------------------------------------------------------------------------------------
// HAND-ADDED (Part 2). Written by hand from "Contract changes" in docs/pathways-v2.md because
// the backend has not exported them yet. Every line above marked HAND-ADDED belongs with this
// block. Replace the whole file with the generated one once the backend's Part 2 schemas land.
// ---------------------------------------------------------------------------------------------

/** A high-school student's grade. Optional on /trails, /advisor and /chat. */
export type Grade = 9 | 10 | 11 | 12;

export type LoadUnit = "credits" | "classes";

export type MilestoneKind = "class" | "exam" | "application" | "licence" | "experience" | "money" | "backup";

export type Milestone = {
  id: string;
  label: string;
  timing: string;
  kind: MilestoneKind;
  detail: string | null;
};

export type Major = {
  name: string;
  note: string | null;
};

export type AboutJob = {
  tasks: Array<string>;
  majors: Array<Major>;
  fallbacks: Array<DestinationCard>;
  guidance_note: string;
};

/** A question the app cannot answer, with the office or person who can. */
export type Ask = {
  who: string;
  question: string;
};

export type ChatIntent = "this_term" | "worth_it" | "cost_difference" | "real_cost" | "major" | "backup";

export type ChatTurn = {
  role: "student" | "advisor";
  text: string;
};

export type ChatCheckin = {
  term: string;
  picks: Array<ChatCheckinPick>;
};

export type ChatCheckinPick = {
  title: string;
  verdict: Verdict;
};

/** Exactly one of `intent` or `question` is sent. */
export type ChatRequest = {
  soc: string;
  life_stage: LifeStage;
  college_years_completed?: number | null;
  target_salary?: number | null;
  study: StudyOption;
  living: Living;
  custom_tuition?: number | null;
  trail_id?: Rating | null;
  grade?: Grade | null;
  checkins?: Array<ChatCheckin>;
  history: Array<ChatTurn>;
  intent?: ChatIntent;
  question?: string;
};

export type ChatSentence = {
  text: string;
  facts: Array<string>;
};

export type ChatResponse = {
  sentences: Array<ChatSentence>;
  ask: Array<Ask>;
  cannot_answer: boolean;
  facts: Array<AdvisorFact>;
  generated_by: "model" | "plan";
  model: string | null;
};
