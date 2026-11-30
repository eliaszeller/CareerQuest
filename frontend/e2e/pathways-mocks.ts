import type { Page, Route } from "@playwright/test";

// Contract-shaped answers for /api/v1/pathways/** (docs/pathways-design.md plus the "Contract
// changes" in docs/pathways-v2.md), so these specs do not depend on careers.db or a model server.
// Everything else still hits the real backend. Every field the API sends is here, nulls included:
// the app checks the shape of each reply.
const source = { name: "BLS Employment Projections and OEWS", version: "2024", license: "Public domain", license_url: "", attribution: "Pay and outlook: U.S. Bureau of Labor Statistics (public domain)." };
const money = (low: number, high = low) => ({ low, high });
const years = (low: number, high = low) => ({ low, high });

export const nurse = {
  soc: "29-1141.00", title: "Registered Nurses", summary: "Assess patients, give treatments, and coordinate care.",
  education: { level: "bachelors", label: "Bachelor's degree", source: "bls" },
  pay: { p10: 66030, p25: 76650, median: 93600, p75: 107960, p90: 135320, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 5.6, annual_openings: 194500, label: "Growing faster than average" },
  fit: { score: 86, reasons: ["Close to the wording of your profile"] }, salary_check: null, over_limit: false,
};
export const physician = {
  soc: "29-1216.00", title: "General Internal Medicine Physicians", summary: "Diagnose and treat adults' illnesses.",
  education: { level: "doctoral_professional", label: "Doctoral or professional degree", source: "bls" },
  pay: { p10: 82120, p25: 133680, median: 239200, p75: null, p90: null, top_coded: true, source: "bls", year: 2024 },
  outlook: null, fit: { score: 55, reasons: [] }, salary_check: null, over_limit: false,
};
const practicalNurse = {
  soc: "29-2061.00", title: "Licensed Practical Nurses", summary: "Give basic nursing care under the direction of registered nurses.",
  education: { level: "certificate", label: "Postsecondary nondegree award", source: "bls" },
  pay: { p10: 45000, p25: 50000, median: 60000, p75: 66000, p90: 77000, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 3, annual_openings: 54000, label: "Growing about as fast as average" },
  fit: { score: 60, reasons: [] }, salary_check: null, over_limit: false,
};
const stateNote = "Rules vary by state: confirm with your state board.";
const fourYear = [
  { study: "community_college_start", label: "Start at a community college", tuition: money(32200), living: money(27800), living_counted: true, estimate: false, note: null },
  { study: "public_in_state", label: "In-state public", tuition: money(47800), living: money(55600), living_counted: true, estimate: false, note: null },
  { study: "public_out_of_state", label: "Out-of-state public", tuition: money(127520), living: money(55600), living_counted: true, estimate: false, note: null },
  { study: "private_nonprofit", label: "Private", tuition: money(180000), living: money(55600), living_counted: true, estimate: false, note: null },
];
export const milestones = [
  { id: "class-prereqs", label: "Finish the nursing prerequisites", timing: "Before you apply to the program", kind: "class", detail: "Each program sets its own list: ask its admissions office which of your courses count." },
  { id: "experience-try", label: "Try it first: shadow or volunteer where nurses work", timing: "This term", kind: "experience", detail: "Three questions to ask: What does a normal shift involve? What is hardest about it? What do you wish you had known?" },
  { id: "money-fafsa", label: "File the FAFSA", timing: "Each year you are in school", kind: "money", detail: null },
  { id: "backup-name", label: "Name a backup", timing: "Before you apply", kind: "backup", detail: null },
  { id: "application-program", label: "Apply to the nursing program", timing: "During your pre-nursing courses", kind: "application", detail: null },
  { id: "exam-nclex", label: "Pass the NCLEX-RN licensing exam", timing: "After you graduate", kind: "exam", detail: stateNote },
  { id: "licence-rn", label: "Get your state registered nurse licence", timing: "After the NCLEX-RN", kind: "licence", detail: null },
];
export const trails = [
  { id: "green", rating: "green", name: "Associate degree first, then bridge", tagline: "Become an RN with a two-year degree, then finish the bachelor's while working.", generic: false,
    stages: [
      { kind: "school", label: "Associate degree in nursing", years: years(2.5, 3), paid: false, note: null },
      { kind: "exam", label: "NCLEX-RN exam", years: years(0), paid: false, note: stateNote },
      { kind: "work", label: "Work as an RN while finishing the bachelor's", years: years(1.5, 2), paid: true, note: null },
    ],
    years_to_start: years(2.5, 3), years_to_full_pay: null, effort_rank: 1, workload: "About 12 credits a term.", pros: ["Paid nursing work sooner"], cons: ["More total years in school"], best_for: "Students who need to earn while they study.",
    costs: [{ study: "public_in_state", label: "In-state public", tuition: money(21000, 30000), living: money(0), living_counted: false, estimate: true, note: null }],
    credits_total: 60, credits_per_term: 12, milestones },
  { id: "blue", rating: "blue", name: "Four-year nursing degree (BSN)", tagline: "The standard full-time route.", generic: false,
    stages: [
      { kind: "school", label: "Bachelor of Science in Nursing", years: years(4), paid: false, note: null },
      { kind: "application", label: "Apply to the nursing program (the clinical years)", years: years(0), paid: false, note: "Entry is competitive." },
      { kind: "exam", label: "NCLEX-RN exam", years: years(0), paid: false, note: stateNote },
      { kind: "licence", label: "State RN licence", years: years(0), paid: false, note: stateNote },
    ],
    years_to_start: years(4), years_to_full_pay: null, effort_rank: 2, workload: "About 15 credits a term.", pros: ["Meets every employer's degree requirement"], cons: ["Four years before nursing pay"], best_for: "Students who can study full time.", costs: fourYear,
    credits_total: 120, credits_per_term: 15, milestones },
  { id: "black", rating: "black", name: "Accelerated BSN", tagline: "A compressed, competitive program.", generic: true,
    stages: [{ kind: "school", label: "Accelerated nursing degree", years: years(3, 3.5), paid: false, note: null }],
    years_to_start: years(3, 3.5), years_to_full_pay: null, effort_rank: 3, workload: "18 or more credits a term, including summers.", pros: ["Fastest way to nursing pay"], cons: ["Little slack if a term goes badly"], best_for: "Students with strong grades.", costs: fourYear,
    credits_total: 120, credits_per_term: 18, milestones },
];
const about = {
  tasks: ["Record patients' medical information and vital signs.", "Administer medications and monitor patients for reactions."],
  majors: [{ name: "Nursing", note: "The direct route: it includes the clinical training." }, { name: "Biology or health sciences", note: null }],
  fallbacks: [practicalNurse],
  guidance_note: "General guidance written by the CareerQuest team, not an official source.",
};
const courses = [
  { id: "C1", code: "BIOL 201", title: "Human Anatomy", credits: 4, details: null, required: false },
  { id: "C2", code: "ENGL 102", title: "College Writing II", credits: 3, details: null, required: false },
  { id: "C3", code: "HIST 210", title: "World History", credits: 3, details: null, required: false },
];

type AdviseBody = { courses: Array<{ id: string; title: string; credits: number | null; required: boolean }>; load: number; load_unit: "credits" | "classes" };
type ChatBody = { intent?: string; question?: string };

export async function mockPathways(page: Page) {
  await page.route("**/api/v1/pathways/**", async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1/pathways/", "");
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "destinations") {
      const body = route.request().postDataJSON() as { query?: string; profile_text?: string; field?: string };
      const signals = Boolean(body.query || body.profile_text || body.field);
      return json({ results: [nurse, physician], generic: !signals, note: signals ? "" : "This is a general list until you tell us more or take the survey.", source });
    }
    if (path === "trails") return json({ occupation: nurse, trails, higher_runs: [], assumptions: ["Tuition is the 2025-26 published price for each year."], sources: [source], about });
    if (path === "advisor") {
      return json({ recommended_trail: "blue", generated_by: "template", model: null, facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
        points: [{ text: "Blue is the standard full-time route.", facts: ["F1"] }, { text: "Green costs less in tuition but takes longer overall.", facts: ["F1"] }] });
    }
    if (path === "courses/read-text") return json({ courses, method: "pattern", warnings: [], dropped: 0 });
    if (path === "courses/read-image") return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ detail: "The image could not be read." }) });
    if (path === "courses/advise") {
      const body = route.request().postDataJSON() as AdviseBody;
      const picks = body.courses.map((course) => course.required
        ? { id: course.id, verdict: "required", reason: "You marked this as required for your program.", builds: [] }
        : /anatomy/i.test(course.title) ? { id: course.id, verdict: "priority", reason: "Builds Biology, which O*NET lists for Registered Nurses.", builds: ["Biology"] }
          : { id: course.id, verdict: "optional", reason: "The title shows no clear link to what O*NET lists for this job.", builds: [] });
      const ids = picks.filter((pick) => pick.verdict !== "optional").map((pick) => pick.id);
      const credits = body.courses.filter((course) => ids.includes(course.id)).reduce((sum, course) => sum + (course.credits ?? 0), 0);
      return json({ picks, schedule: { ids, credits, note: `Fits within your usual load of ${body.load} ${body.load_unit}.`, skipped: [] },
        ask: [{ who: "Your academic advisor", question: "Which of these does the nursing program require before I can apply?" }],
        cautions: ["Confirm the order of sequence courses with the catalog."], generated_by: "template", model: null });
    }
    if (path === "chat") {
      const body = route.request().postDataJSON() as ChatBody;
      // The model is off in these specs: every answer is built from the plan's facts.
      return json({ sentences: [{ text: body.intent === "real_cost" ? "The prices on your trail are sticker prices, before grants and scholarships." : "The blue trail takes 4 years to the first paycheck in the field.", facts: ["F1"] }],
        ask: [{ who: "The financial aid office", question: "What would my net price be after grants and scholarships?" }], cannot_answer: false,
        facts: [{ id: "F1", text: "Blue trail: 4 years to the first paycheck in the field. Sticker price is before aid." }], generated_by: "plan", model: null });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not found" }) });
  });
}

/** The quick start: three questions, ending on the destination screen. */
export async function quickStart(page: Page, name: string, stage: "College" | "High school" = "College") {
  await page.getByRole("navigation").getByRole("button", { name: "Get started" }).click();
  await page.getByLabel(/What should we call you/).fill(name);
  await page.getByRole("radio", { name: new RegExp(`^${stage}`) }).check();
  await page.getByRole("button", { name: stage === "College" ? "Sophomore" : "Grade 11", exact: true }).click();
  await page.getByLabel(/What are you into/).fill("biology, helping people");
  await page.getByRole("button", { name: /Show me careers/ }).click();
  await page.getByRole("heading", { name: "Choose your destination." }).waitFor();
}
