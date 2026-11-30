// Contract-shaped sample data shared by the pathways unit tests.
import type { CourseAdvice, CourseList, DataSource, DestinationCard, DestinationsResponse, Trail, TrailsResponse } from "./contract";

export const blsSource: DataSource = { name: "BLS", version: "2024", license: "Public domain", license_url: "", attribution: "Pay and outlook: U.S. Bureau of Labor Statistics." };

export const nurseCard: DestinationCard = {
  soc: "29-1141.00", title: "Registered Nurses", summary: "Assess patients and coordinate their care.",
  education: { level: "bachelors", label: "Bachelor's degree", source: "bls" },
  pay: { p10: 66000, p25: 77000, median: 94000, p75: 108000, p90: 135000, top_coded: false, source: "bls", year: 2024 },
  outlook: { growth_pct: 5.6, annual_openings: 194500, label: "Growing faster than average: +5.6% projected over ten years, about 194,500 openings a year (BLS)" },
  fit: { score: 86, reasons: ["Matches your character", "Median pay meets your $80K target"] },
  salary_check: { status: "typical", note: "$80K is typical for this job." },
};

export const physicianCard: DestinationCard = {
  soc: "29-1216.00", title: "General Internal Medicine Physicians", summary: "Diagnose and treat adults.",
  education: { level: "doctoral_professional", label: "Doctoral or professional degree", source: "bls" },
  pay: { p10: 82000, p25: 134000, median: 239200, p75: null, p90: null, top_coded: true, source: "bls", year: 2024 },
  outlook: null, fit: { score: 50, reasons: [] }, salary_check: null,
};

export const destinationsResponse: DestinationsResponse = { results: [nurseCard, physicianCard], generic: false, note: "", source: blsSource };

export const blueTrail: Trail = {
  id: "blue", rating: "blue", name: "Four-year nursing degree", tagline: "The standard full-time route.", generic: false,
  stages: [
    { kind: "school", label: "Bachelor of Science in Nursing", years: { low: 4, high: 4 }, paid: false, note: null },
    { kind: "exam", label: "NCLEX-RN exam", years: { low: 0, high: 0 }, paid: false, note: "Rules vary by state: confirm with your state board." },
    { kind: "licence", label: "State RN licence", years: { low: 0, high: 0 }, paid: false, note: null },
  ],
  years_to_start: { low: 4, high: 4 }, workload: "About 15 credits a term.", pros: ["Meets every employer's requirement"], cons: ["Four years before nursing pay"],
  best_for: "Students who can study full time.",
  costs: [
    { study: "community_college_start", label: "Start at a community college", tuition: { low: 32200, high: 32200 }, living: { low: 0, high: 0 }, estimate: false, note: "Living at home for the first two years." },
    { study: "public_in_state", label: "In-state public", tuition: { low: 47800, high: 47800 }, living: { low: 55600, high: 55600 }, estimate: false, note: null },
    { study: "public_out_of_state", label: "Out-of-state public", tuition: { low: 127520, high: 127520 }, living: { low: 55600, high: 55600 }, estimate: false, note: null },
    { study: "private_nonprofit", label: "Private", tuition: { low: 180000, high: 180000 }, living: { low: 55600, high: 55600 }, estimate: false, note: null },
  ],
};

export const greenTrail: Trail = {
  id: "green", rating: "green", name: "Associate degree first", tagline: "Work as a nurse sooner.", generic: true,
  stages: [
    { kind: "school", label: "Associate degree in nursing", years: { low: 2.5, high: 3 }, paid: false, note: null },
    { kind: "work", label: "Work while finishing the bachelor's", years: { low: 1.5, high: 2 }, paid: true, note: null },
  ],
  years_to_start: { low: 2.5, high: 3 }, workload: "About 12 credits a term.", pros: ["Lowest tuition"], cons: ["More total years"],
  best_for: "Students who need to earn while they study.",
  costs: [
    { study: "public_in_state", label: "In-state public", tuition: { low: 21000, high: 30000 }, living: { low: 0, high: 0 }, estimate: true, note: null },
  ],
};

export const trailsResponse: TrailsResponse = {
  occupation: nurseCard, trails: [blueTrail, greenTrail], higher_runs: [],
  assumptions: ["You have completed 0 years of college."], sources: [blsSource],
};

export const courseList: CourseList = {
  method: "pattern", warnings: [],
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
  schedule: { ids: ["C2", "C1"], credits: 7, note: "Required courses go in first." },
  advisor_questions: ["Which of these does the nursing program require?"],
  cautions: ["Confirm the order of sequence courses with the catalog."],
  generated_by: "template", model: null,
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
