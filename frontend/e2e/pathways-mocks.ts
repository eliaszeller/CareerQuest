import type { Page, Route } from "@playwright/test";

// Contract-shaped answers for /api/v1/pathways/** (see docs/pathways-design.md), so these specs
// do not depend on careers.db or a model server. Everything else still hits the real backend.
// Every field the real API sends is here, nulls included: the app checks the shape of each reply.
const source = { name: "BLS Employment Projections and OEWS", version: "2024", license: "Public domain", license_url: "", attribution: "Pay and outlook: U.S. Bureau of Labor Statistics (public domain)." };
const money = (low: number, high = low) => ({ low, high });
const years = (low: number, high = low) => ({ low, high });

export const nurse = {
  soc: "29-1141.00", title: "Registered Nurses", summary: "Assess patients, give treatments, and coordinate care.",
  education: { level: "bachelors", label: "Bachelor's degree", source: "bls" },
  pay: { p10: 66030, p25: 76650, median: 93600, p75: 107960, p90: 135320, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 5.6, annual_openings: 194500, label: "Growing faster than average" },
  fit: { score: 86, reasons: ["Matches your character"] }, salary_check: null,
};
export const physician = {
  soc: "29-1216.00", title: "General Internal Medicine Physicians", summary: "Diagnose and treat adults' illnesses.",
  education: { level: "doctoral_professional", label: "Doctoral or professional degree", source: "bls" },
  pay: { p10: 82120, p25: 133680, median: 239200, p75: null, p90: null, top_coded: true, source: "bls", year: 2024 },
  outlook: null, fit: { score: 55, reasons: [] }, salary_check: null,
};
const stateNote = "Rules vary by state: confirm with your state board.";
const fourYear = [
  { study: "community_college_start", label: "Start at a community college", tuition: money(32200), living: money(27800), estimate: false, note: null },
  { study: "public_in_state", label: "In-state public", tuition: money(47800), living: money(55600), estimate: false, note: null },
  { study: "public_out_of_state", label: "Out-of-state public", tuition: money(127520), living: money(55600), estimate: false, note: null },
  { study: "private_nonprofit", label: "Private", tuition: money(180000), living: money(55600), estimate: false, note: null },
];
export const trails = [
  { id: "green", rating: "green", name: "Associate degree first, then bridge", tagline: "Become an RN with a two-year degree, then finish the bachelor's while working.", generic: false,
    stages: [
      { kind: "school", label: "Associate degree in nursing", years: years(2.5, 3), paid: false, note: null },
      { kind: "exam", label: "NCLEX-RN exam", years: years(0), paid: false, note: stateNote },
      { kind: "work", label: "Work as an RN while finishing the bachelor's", years: years(1.5, 2), paid: true, note: null },
    ],
    years_to_start: years(2.5, 3), workload: "About 12 credits a term.", pros: ["Paid nursing work sooner"], cons: ["More total years in school"], best_for: "Students who need to earn while they study.",
    costs: [{ study: "public_in_state", label: "In-state public", tuition: money(21000, 30000), living: money(0), estimate: true, note: null }] },
  { id: "blue", rating: "blue", name: "Four-year nursing degree (BSN)", tagline: "The standard full-time route.", generic: false,
    stages: [
      { kind: "school", label: "Bachelor of Science in Nursing", years: years(4), paid: false, note: null },
      { kind: "exam", label: "NCLEX-RN exam", years: years(0), paid: false, note: stateNote },
      { kind: "licence", label: "State RN licence", years: years(0), paid: false, note: stateNote },
    ],
    years_to_start: years(4), workload: "About 15 credits a term.", pros: ["Meets every employer's degree requirement"], cons: ["Four years before nursing pay"], best_for: "Students who can study full time.", costs: fourYear },
  { id: "black", rating: "black", name: "Accelerated BSN", tagline: "A compressed, competitive program.", generic: true,
    stages: [{ kind: "school", label: "Accelerated nursing degree", years: years(3, 3.5), paid: false, note: null }],
    years_to_start: years(3, 3.5), workload: "18 or more credits a term, including summers.", pros: ["Fastest way to nursing pay"], cons: ["Little slack if a term goes badly"], best_for: "Students with strong grades.", costs: fourYear },
];
const courses = [
  { id: "C1", code: "BIOL 201", title: "Human Anatomy", credits: 4, details: null, required: false },
  { id: "C2", code: "ENGL 102", title: "College Writing II", credits: 3, details: null, required: false },
  { id: "C3", code: "HIST 210", title: "World History", credits: 3, details: null, required: false },
];

type AdviseBody = { courses: Array<{ id: string; title: string; credits: number | null; required: boolean }>; load_credits: number };

export async function mockPathways(page: Page) {
  await page.route("**/api/v1/pathways/**", async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1/pathways/", "");
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "destinations") {
      const body = route.request().postDataJSON() as { query?: string; profile_text?: string; field?: string };
      const signals = Boolean(body.query || body.profile_text || body.field);
      return json({ results: [nurse, physician], generic: !signals, note: signals ? "" : "This is a general list until you add to your character or take the survey.", source });
    }
    if (path === "trails") return json({ occupation: nurse, trails, higher_runs: [], assumptions: ["Tuition is the 2025-26 published price for each year."], sources: [source] });
    if (path === "advisor") {
      return json({ recommended_trail: "blue", generated_by: "template", model: null, facts: [{ id: "F1", text: "Blue trail: 4 years to first paycheck." }],
        points: [{ text: "Blue is the standard full-time route.", facts: ["F1"] }, { text: "Green costs less in tuition but takes longer overall.", facts: ["F1"] }] });
    }
    if (path === "courses/read-text") return json({ courses, method: "pattern", warnings: [] });
    if (path === "courses/read-image") return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ detail: "The image could not be read." }) });
    if (path === "courses/advise") {
      const body = route.request().postDataJSON() as AdviseBody;
      const picks = body.courses.map((course) => course.required
        ? { id: course.id, verdict: "required", reason: "You marked this as required for your program.", builds: [] }
        : /anatomy/i.test(course.title) ? { id: course.id, verdict: "priority", reason: "Builds knowledge nurses use every day.", builds: ["Biology"] }
          : { id: course.id, verdict: "optional", reason: "Not closely tied to this career's listed skills.", builds: [] });
      const ids = picks.filter((pick) => pick.verdict !== "optional").map((pick) => pick.id);
      const credits = body.courses.filter((course) => ids.includes(course.id)).reduce((sum, course) => sum + (course.credits ?? 0), 0);
      return json({ picks, schedule: { ids, credits, note: `Fits within your ${body.load_credits}-credit load.` },
        advisor_questions: ["Which of these does the nursing program require before I can apply?"], cautions: ["Confirm the order of sequence courses with the catalog."], generated_by: "template", model: null });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not found" }) });
  });
}

/** Build and confirm a minimal character, ending on the "Choose your pathfinder." screen. */
export async function quickCharacter(page: Page, name: string, stage = "College") {
  await page.getByRole("button", { name: "Start your quest" }).click();
  await page.getByRole("button", { name: /Recommended Build my character/ }).click();
  await page.getByLabel(/what should we call/i).fill(name);
  await page.getByRole("radio", { name: stage, exact: true }).check();
  await page.getByRole("button", { name: /04 Review/ }).click();
  await page.getByRole("checkbox", { name: /reviewed my character/ }).check();
  await page.getByRole("button", { name: /Confirm my character/ }).click();
  await page.getByRole("heading", { name: "Choose your pathfinder." }).waitFor();
}
