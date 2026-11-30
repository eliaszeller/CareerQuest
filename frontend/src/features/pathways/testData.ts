// Contract-shaped sample data shared by the pathways unit tests.
import type { About, ChatResponse, CourseAdvice, CourseList, DataSource, DestinationCard, DestinationsResponse, Milestone, Trail, TrailsResponse } from "./contract";

export const blsSource: DataSource = { name: "BLS", version: "2024", license: "Public domain", license_url: "", attribution: "Pay and outlook: U.S. Bureau of Labor Statistics." };

export const nurseCard: DestinationCard = {
  soc: "29-1141.00", title: "Registered Nurses", summary: "Assess patients and coordinate their care.",
  education: { level: "bachelors", label: "Bachelor's degree", source: "bls" },
  pay: { p10: 66000, p25: 77000, median: 94000, p75: 108000, p90: 135000, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 5.6, annual_openings: 194500, label: "Growing faster than average: +5.6% projected over ten years, about 194,500 openings a year (BLS)" },
  fit: { score: 86, reasons: ["Matches your character", "Median pay meets your $80K target"] },
  salary_check: { status: "typical", note: "$80K is typical for this job." }, over_limit: false,
};

export const physicianCard: DestinationCard = {
  soc: "29-1216.00", title: "General Internal Medicine Physicians", summary: "Diagnose and treat adults.",
  education: { level: "doctoral_professional", label: "Doctoral or professional degree", source: "bls" },
  pay: { p10: 82000, p25: 134000, median: 239200, p75: null, p90: null, top_coded: true, source: "bls", year: 2024 },
  outlook: null, fit: { score: 50, reasons: [] }, salary_check: null, over_limit: false,
};

/** A career the student searched for that needs more schooling than the limit they set. */
export const lawyerCard: DestinationCard = {
  soc: "23-1011.00", title: "Lawyers", summary: "Advise and represent clients.",
  education: { level: "doctoral_professional", label: "Doctoral or professional degree", source: "bls" },
  pay: { p10: 72000, p25: 99000, median: 151000, p75: 216000, p90: null, top_coded: true, source: "bls", year: 2024 },
  outlook: { growth_pct: 5, annual_openings: 35000, label: "Growing about as fast as average" },
  fit: { score: 90, reasons: ["Matches your search for “lawyer”"] }, salary_check: null, over_limit: true,
};

export const practicalNurseCard: DestinationCard = {
  soc: "29-2061.00", title: "Licensed Practical Nurses", summary: "Give basic nursing care under the direction of registered nurses.",
  education: { level: "certificate", label: "Postsecondary nondegree award", source: "bls" },
  pay: { p10: 45000, p25: 50000, median: 60000, p75: 66000, p90: 77000, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 3, annual_openings: 54000, label: "Growing about as fast as average" },
  fit: { score: 60, reasons: [] }, salary_check: null, over_limit: false,
};

export const destinationsResponse: DestinationsResponse = { results: [nurseCard, physicianCard], generic: false, note: "", source: blsSource };

export const milestones: Milestone[] = [
  { id: "class-prereqs", label: "Finish anatomy and physiology", timing: "This year", kind: "class", detail: "Programs set their own prerequisite list: check each one." },
  { id: "experience-shadow", label: "Shadow or volunteer where nurses work", timing: "This term", kind: "experience", detail: "Ask: what does a normal shift involve?" },
  { id: "money-fafsa", label: "File the FAFSA", timing: "Each year you are in school", kind: "money", detail: null },
  { id: "application-program", label: "Apply to the nursing program", timing: "The year before the clinical years", kind: "application", detail: null },
  { id: "exam-nclex", label: "Pass the NCLEX-RN", timing: "After you graduate", kind: "exam", detail: "Rules vary by state: confirm with your state board." },
  { id: "backup-name", label: "Name a backup", timing: "Before you apply", kind: "backup", detail: null },
];

export const blueTrail: Trail = {
  id: "blue", rating: "blue", name: "Four-year nursing degree", tagline: "The standard full-time route.", generic: false,
  stages: [
    { kind: "school", label: "Bachelor of Science in Nursing", years: { low: 4, high: 4 }, paid: false, note: null },
    { kind: "application", label: "Apply to the nursing program", years: { low: 0, high: 0 }, paid: false, note: "Entry is competitive." },
    { kind: "exam", label: "NCLEX-RN exam", years: { low: 0, high: 0 }, paid: false, note: "Rules vary by state: confirm with your state board." },
    { kind: "licence", label: "State RN licence", years: { low: 0, high: 0 }, paid: false, note: null },
  ],
  years_to_start: { low: 4, high: 4 }, years_to_full_pay: null, effort_rank: 2, workload: "About 15 credits a term.",
  pros: ["Meets every employer's requirement"], cons: ["Four years before nursing pay"],
  best_for: "Students who can study full time.",
  costs: [
    { study: "community_college_start", label: "Start at a community college", tuition: { low: 32200, high: 32200 }, living: { low: 0, high: 0 }, living_counted: false, estimate: false, note: "Living at home for the first two years." },
    { study: "public_in_state", label: "In-state public", tuition: { low: 47800, high: 47800 }, living: { low: 55600, high: 55600 }, living_counted: true, estimate: false, note: null },
    { study: "public_out_of_state", label: "Out-of-state public", tuition: { low: 127520, high: 127520 }, living: { low: 55600, high: 55600 }, living_counted: true, estimate: false, note: null },
    { study: "private_nonprofit", label: "Private", tuition: { low: 180000, high: 180000 }, living: { low: 55600, high: 55600 }, living_counted: true, estimate: false, note: null },
  ],
  credits_total: 120, credits_per_term: 15, milestones,
};

export const greenTrail: Trail = {
  id: "green", rating: "green", name: "Associate degree first", tagline: "Work as a nurse sooner.", generic: true,
  stages: [
    { kind: "school", label: "Associate degree in nursing", years: { low: 2.5, high: 3 }, paid: false, note: null },
    { kind: "work", label: "Work while finishing the bachelor's", years: { low: 1.5, high: 2 }, paid: true, note: null },
  ],
  years_to_start: { low: 2.5, high: 3 }, years_to_full_pay: { low: 4, high: 5 }, effort_rank: 1, workload: "About 12 credits a term.",
  pros: ["Lowest tuition"], cons: ["More total years"],
  best_for: "Students who need to earn while they study.",
  costs: [
    { study: "public_in_state", label: "In-state public", tuition: { low: 21000, high: 30000 }, living: { low: 0, high: 0 }, living_counted: false, estimate: true, note: null },
  ],
  credits_total: 60, credits_per_term: 12, milestones: milestones.slice(0, 3),
};

export const aboutJob: About = {
  tasks: ["Record patients' medical information and vital signs.", "Administer medications and monitor patients for reactions."],
  majors: [{ name: "Nursing", note: "The direct route: it includes the clinical training." }, { name: "Biology or health sciences", note: null }],
  fallbacks: [practicalNurseCard],
  guidance_note: "General guidance written by the CareerQuest team, not an official source.",
};

export const trailsResponse: TrailsResponse = {
  occupation: nurseCard, trails: [blueTrail, greenTrail], higher_runs: [],
  assumptions: ["You have completed 0 years of college."], sources: [blsSource], about: aboutJob,
};

export const courseList: CourseList = {
  method: "pattern", warnings: [], dropped: 0,
  courses: [
    { id: "C1", code: "BIOL 201", title: "Human Anatomy", credits: 4, details: null, required: false },
    { id: "C2", code: "ENGL 102", title: "College Writing II", credits: 3, details: null, required: false },
  ],
};

export const courseAdvice: CourseAdvice = {
  picks: [
    { id: "C1", verdict: "priority", reason: "Builds knowledge nurses use every day.", builds: ["Biology"] },
    { id: "C2", verdict: "required", reason: "You marked this as required for your program.", builds: [] },
  ],
  schedule: { ids: ["C2", "C1"], credits: 7, note: "Required courses go in first.", skipped: [] },
  ask: [{ who: "Your academic advisor", question: "Which of these does the nursing program require?" }],
  cautions: ["Confirm the order of sequence courses with the catalog."],
  generated_by: "template", model: null,
};

/** POST /chat answered by code from the plan's facts: what every student gets, model or not. */
export const chatFromPlan: ChatResponse = {
  sentences: [
    { text: "The blue trail takes 4 years to the first paycheck in the field.", facts: ["F1"] },
    { text: "Its tuition is $47,800 at in-state public prices, before aid.", facts: ["F2"] },
  ],
  ask: [{ who: "The financial aid office", question: "What would my net price be after grants and scholarships?" }],
  cannot_answer: false,
  facts: [{ id: "F1", text: "Blue trail: 4 years to the first paycheck in the field." }, { id: "F2", text: "Blue trail tuition: $47,800 at in-state public prices." }],
  generated_by: "plan", model: null,
};

export const chatFromModel: ChatResponse = {
  sentences: [{ text: "Yes: the green trail leaves room for a job, at about 12 credits a term.", facts: ["F3"] }],
  ask: [], cannot_answer: false, facts: [{ id: "F3", text: "Green trail workload: about 12 credits a term." }],
  generated_by: "model", model: "class-model",
};

/** The fixed reply to self-harm or crisis language: no career advice and no facts. */
export const chatCrisis: ChatResponse = {
  sentences: [
    { text: "That sounds really hard, and it matters more than any plan.", facts: [] },
    { text: "Please talk to a trusted adult or your school counsellor today. In the US you can call or text 988 at any time.", facts: [] },
  ],
  ask: [], cannot_answer: false, facts: [], generated_by: "plan", model: null,
};

/** A fetch stand-in that answers by URL fragment. Unknown URLs get an empty 404. */
export function fakeFetch(routes: Record<string, unknown>, status = 200) {
  return async (url: string | URL | Request) => {
    const key = Object.keys(routes).find((fragment) => String(url).includes(fragment));
    const body = key ? routes[key] : { detail: "Not found" };
    const code = key ? status : 404;
    return { ok: code < 400, status: code, json: async () => body } as Response;
  };
}
