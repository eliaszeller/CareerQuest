// Runtime checks for everything the pathways API sends back. A 200 reply of the wrong shape must
// become an ordinary error state, never a crash in render. Each reader copies the fields the
// screens use into a fresh object, so nothing unchecked travels further.
//
// The tables below are keyed by the generated contract types: when the contract gains a value,
// TypeScript reports the table that needs it.
//
// Fields added in v2 are read leniently when they are missing (an older backend simply has no
// milestones, no "about" block, no skipped list): the screen shows less, never an error. A field
// that is present but the wrong shape is still an error.
import type {
  AboutJob, AdvisorFact, AdvisorResponse, Ask, ChatIntent, ChatResponse, Course, CourseAdvice, CourseList, DataSource, DestinationCard,
  DestinationsResponse, Education, EducationLevel, Grade, Living, LoadUnit, Milestone, MilestoneKind, Money, Outlook, Pay, Rating,
  SalaryCheck, Stage, StudyOption, Trail, TrailCost, TrailsResponse, Verdict, Years,
} from "./contract";

export const RATING_IDS: Record<Rating, true> = { green: true, blue: true, black: true };
export const STUDY_IDS: Record<StudyOption, true> = { community_college_start: true, public_in_state: true, public_out_of_state: true, private_nonprofit: true, my_school: true };
export const LIVING_IDS: Record<Living, true> = { campus: true, home: true };
export const LOAD_UNITS: Record<LoadUnit, true> = { credits: true, classes: true };
export const MILESTONE_KINDS: Record<MilestoneKind, true> = { class: true, exam: true, application: true, licence: true, experience: true, money: true, backup: true };
export const CHAT_INTENTS: Record<ChatIntent, true> = { this_term: true, worth_it: true, cost_difference: true, real_cost: true, major: true, backup: true };
const CHAT_WRITERS: Record<ChatResponse["generated_by"], true> = { model: true, plan: true };

/** True for 9, 10, 11 or 12: the grades a high-school student can be in. */
export function isGrade(value: unknown): value is Grade {
  return value === 9 || value === 10 || value === 11 || value === 12;
}
export const VERDICT_IDS: Record<Verdict, true> = { required: true, priority: true, good: true, optional: true };
export const EDUCATION_LEVELS: Record<EducationLevel, true> = {
  none: true, high_school: true, certificate: true, some_college: true, associate: true, bachelors: true, masters: true, doctoral_professional: true,
};
const STAGE_KIND_IDS: Record<Stage["kind"], true> = { school: true, training: true, work: true, exam: true, licence: true, application: true };
const EDUCATION_SOURCES: Record<Education["source"], true> = { bls: true, job_zone: true, override: true };
const PAY_SOURCES: Record<Pay["source"], true> = { bls: true, postings: true };
const SALARY_STATUSES: Record<SalaryCheck["status"], true> = { lower: true, typical: true, above_typical: true, top_tenth: true, beyond: true, unknown: true };
const WRITERS: Record<AdvisorResponse["generated_by"], true> = { model: true, template: true };
const READ_METHODS: Record<CourseList["method"], true> = { vision_model: true, text_model: true, pattern: true };

/** Thrown with the path of the first field that did not match, for example "trails[0].costs[1].tuition". */
export class ShapeError extends Error {
  constructor(where: string) {
    super(`Unexpected value at ${where}`);
    this.name = "ShapeError";
  }
}

type Reader<T> = (value: unknown, where: string) => T;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** True when `value` is one of the keys of `table`. */
export function isKey<K extends string>(table: Record<K, unknown>, value: unknown): value is K {
  return typeof value === "string" && Object.hasOwn(table, value);
}

const record: Reader<Record<string, unknown>> = (value, where) => {
  if (!isRecord(value)) throw new ShapeError(where);
  return value;
};
const text: Reader<string> = (value, where) => {
  if (typeof value !== "string") throw new ShapeError(where);
  return value;
};
const filled: Reader<string> = (value, where) => {
  if (typeof value !== "string" || !value.trim()) throw new ShapeError(where);
  return value;
};
const number: Reader<number> = (value, where) => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ShapeError(where);
  return value;
};
const flag: Reader<boolean> = (value, where) => {
  if (typeof value !== "boolean") throw new ShapeError(where);
  return value;
};
/** A missing field and an explicit null both mean "no value". */
function orNull<T>(read: Reader<T>): Reader<T | null> {
  return (value, where) => value === null || value === undefined ? null : read(value, where);
}
/** For fields added in v2: a missing field (or null) takes the value an older backend implies. */
function orElse<T>(read: Reader<T>, fallback: () => T): Reader<T> {
  return (value, where) => value === null || value === undefined ? fallback() : read(value, where);
}
function list<T>(read: Reader<T>): Reader<T[]> {
  return (value, where) => {
    if (!Array.isArray(value)) throw new ShapeError(where);
    return value.map((item, index) => read(item, `${where}[${index}]`));
  };
}
function oneOf<K extends string>(table: Record<K, unknown>): Reader<K> {
  return (value, where) => {
    if (!isKey(table, value)) throw new ShapeError(where);
    return value;
  };
}
const texts = list(text);

const range: Reader<Money> = (value, where) => {
  const item = record(value, where);
  return { low: number(item.low, `${where}.low`), high: number(item.high, `${where}.high`) };
};
const years: Reader<Years> = range;

const pay: Reader<Pay> = (value, where) => {
  const item = record(value, where);
  const amount = orNull(number);
  return {
    p10: amount(item.p10, `${where}.p10`), p25: amount(item.p25, `${where}.p25`), median: amount(item.median, `${where}.median`),
    p75: amount(item.p75, `${where}.p75`), p90: amount(item.p90, `${where}.p90`), top_coded: flag(item.top_coded, `${where}.top_coded`),
    source: oneOf(PAY_SOURCES)(item.source, `${where}.source`), year: amount(item.year, `${where}.year`),
  };
};
const outlook: Reader<Outlook> = (value, where) => {
  const item = record(value, where);
  return { growth_pct: number(item.growth_pct, `${where}.growth_pct`), annual_openings: number(item.annual_openings, `${where}.annual_openings`), label: text(item.label, `${where}.label`) };
};
const salaryCheck: Reader<SalaryCheck> = (value, where) => {
  const item = record(value, where);
  return { status: oneOf(SALARY_STATUSES)(item.status, `${where}.status`), note: text(item.note, `${where}.note`) };
};
const source: Reader<DataSource> = (value, where) => {
  const item = record(value, where);
  return {
    name: text(item.name, `${where}.name`), version: text(item.version, `${where}.version`), license: text(item.license, `${where}.license`),
    license_url: text(item.license_url, `${where}.license_url`), attribution: text(item.attribution, `${where}.attribution`),
  };
};

const card: Reader<DestinationCard> = (value, where) => {
  const item = record(value, where);
  const education = record(item.education, `${where}.education`);
  const fit = record(item.fit, `${where}.fit`);
  return {
    soc: filled(item.soc, `${where}.soc`), title: filled(item.title, `${where}.title`), summary: text(item.summary, `${where}.summary`),
    education: {
      level: oneOf(EDUCATION_LEVELS)(education.level, `${where}.education.level`), label: text(education.label, `${where}.education.label`),
      source: oneOf(EDUCATION_SOURCES)(education.source, `${where}.education.source`),
    },
    pay: orNull(pay)(item.pay, `${where}.pay`), outlook: orNull(outlook)(item.outlook, `${where}.outlook`),
    fit: { score: number(fit.score, `${where}.fit.score`), reasons: texts(fit.reasons, `${where}.fit.reasons`) },
    salary_check: orNull(salaryCheck)(item.salary_check, `${where}.salary_check`),
    over_limit: orElse(flag, () => false)(item.over_limit, `${where}.over_limit`),
  };
};

const stage: Reader<Stage> = (value, where) => {
  const item = record(value, where);
  return {
    kind: oneOf(STAGE_KIND_IDS)(item.kind, `${where}.kind`), label: text(item.label, `${where}.label`), years: years(item.years, `${where}.years`),
    paid: flag(item.paid, `${where}.paid`), note: orNull(text)(item.note, `${where}.note`),
  };
};
const cost: Reader<TrailCost> = (value, where) => {
  const item = record(value, where);
  const living = range(item.living, `${where}.living`);
  return {
    study: oneOf(STUDY_IDS)(item.study, `${where}.study`), label: text(item.label, `${where}.label`), tuition: range(item.tuition, `${where}.tuition`),
    // Before living_counted existed, living costs of 0/0 meant "not counted".
    living, living_counted: orElse(flag, () => living.high > 0)(item.living_counted, `${where}.living_counted`),
    estimate: flag(item.estimate, `${where}.estimate`), note: orNull(text)(item.note, `${where}.note`),
  };
};
const milestone: Reader<Milestone> = (value, where) => {
  const item = record(value, where);
  return {
    id: filled(item.id, `${where}.id`), label: filled(item.label, `${where}.label`), timing: text(item.timing, `${where}.timing`),
    kind: oneOf(MILESTONE_KINDS)(item.kind, `${where}.kind`), detail: orNull(text)(item.detail, `${where}.detail`),
  };
};
/** Milestones are ticked by id, so an id may appear only once: later repeats are dropped. */
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)));
}
const trail: Reader<Trail> = (value, where) => {
  const item = record(value, where);
  return {
    id: oneOf(RATING_IDS)(item.id, `${where}.id`), rating: oneOf(RATING_IDS)(item.rating, `${where}.rating`), name: text(item.name, `${where}.name`),
    tagline: text(item.tagline, `${where}.tagline`), generic: flag(item.generic, `${where}.generic`), stages: list(stage)(item.stages, `${where}.stages`),
    years_to_start: years(item.years_to_start, `${where}.years_to_start`),
    years_to_full_pay: orNull(years)(item.years_to_full_pay, `${where}.years_to_full_pay`),
    effort_rank: orElse(number, () => 1)(item.effort_rank, `${where}.effort_rank`), workload: text(item.workload, `${where}.workload`),
    pros: texts(item.pros, `${where}.pros`), cons: texts(item.cons, `${where}.cons`), best_for: text(item.best_for, `${where}.best_for`),
    costs: list(cost)(item.costs, `${where}.costs`),
    credits_total: orNull(number)(item.credits_total, `${where}.credits_total`),
    credits_per_term: orNull(number)(item.credits_per_term, `${where}.credits_per_term`),
    milestones: uniqueById(orElse(list(milestone), () => [])(item.milestones, `${where}.milestones`)),
  };
};
const emptyAbout = (): AboutJob => ({ tasks: [], majors: [], fallbacks: [], guidance_note: "" });
const about: Reader<AboutJob> = (value, where) => {
  const item = record(value, where);
  return {
    tasks: orElse(texts, () => [])(item.tasks, `${where}.tasks`),
    majors: orElse(list((entry, at) => {
      const major = record(entry, at);
      return { name: filled(major.name, `${at}.name`), note: orNull(text)(major.note, `${at}.note`) };
    }), () => [])(item.majors, `${where}.majors`),
    fallbacks: orElse(list(card), () => [])(item.fallbacks, `${where}.fallbacks`),
    guidance_note: orElse(text, () => "")(item.guidance_note, `${where}.guidance_note`),
  };
};
const ask: Reader<Ask> = (value, where) => {
  const item = record(value, where);
  return { who: filled(item.who, `${where}.who`), question: filled(item.question, `${where}.question`) };
};
const fact: Reader<AdvisorFact> = (value, where) => {
  const item = record(value, where);
  return { id: filled(item.id, `${where}.id`), text: text(item.text, `${where}.text`) };
};

export const readCourse: Reader<Course> = (value, where) => {
  const item = record(value, where);
  return {
    id: filled(item.id, `${where}.id`), code: orNull(text)(item.code, `${where}.code`), title: text(item.title, `${where}.title`),
    credits: orNull(number)(item.credits, `${where}.credits`), details: orNull(text)(item.details, `${where}.details`), required: flag(item.required, `${where}.required`),
  };
};

export function readDestinations(value: unknown): DestinationsResponse {
  const item = record(value, "destinations");
  return {
    results: list(card)(item.results, "destinations.results"), generic: flag(item.generic, "destinations.generic"),
    note: text(item.note, "destinations.note"), source: source(item.source, "destinations.source"),
  };
}

export function readTrails(value: unknown): TrailsResponse {
  const item = record(value, "trails");
  return {
    occupation: card(item.occupation, "trails.occupation"), trails: list(trail)(item.trails, "trails.trails"),
    higher_runs: list(card)(item.higher_runs, "trails.higher_runs"), assumptions: texts(item.assumptions, "trails.assumptions"),
    sources: list(source)(item.sources, "trails.sources"), about: orElse(about, emptyAbout)(item.about, "trails.about"),
  };
}

export function readAdvisor(value: unknown): AdvisorResponse {
  const item = record(value, "advisor");
  return {
    recommended_trail: oneOf(RATING_IDS)(item.recommended_trail, "advisor.recommended_trail"),
    points: list((entry, where) => {
      const point = record(entry, where);
      return { text: text(point.text, `${where}.text`), facts: texts(point.facts, `${where}.facts`) };
    })(item.points, "advisor.points"),
    facts: list(fact)(item.facts, "advisor.facts"),
    generated_by: oneOf(WRITERS)(item.generated_by, "advisor.generated_by"), model: orNull(text)(item.model, "advisor.model"),
  };
}

export function readCourseList(value: unknown): CourseList {
  const item = record(value, "courses");
  return {
    courses: list(readCourse)(item.courses, "courses.courses"), method: oneOf(READ_METHODS)(item.method, "courses.method"),
    warnings: texts(item.warnings, "courses.warnings"), dropped: orElse(number, () => 0)(item.dropped, "courses.dropped"),
  };
}

export function readCourseAdvice(value: unknown): CourseAdvice {
  const item = record(value, "advice");
  const schedule = record(item.schedule, "advice.schedule");
  return {
    picks: list((entry, where) => {
      const pick = record(entry, where);
      return {
        id: filled(pick.id, `${where}.id`), verdict: oneOf(VERDICT_IDS)(pick.verdict, `${where}.verdict`),
        reason: text(pick.reason, `${where}.reason`), builds: texts(pick.builds, `${where}.builds`),
      };
    })(item.picks, "advice.picks"),
    schedule: {
      ids: texts(schedule.ids, "advice.schedule.ids"), credits: orNull(number)(schedule.credits, "advice.schedule.credits"), note: text(schedule.note, "advice.schedule.note"),
      skipped: orElse(list((entry, where) => {
        const skipped = record(entry, where);
        return { id: filled(skipped.id, `${where}.id`), why: text(skipped.why, `${where}.why`) };
      }), () => [])(schedule.skipped, "advice.schedule.skipped"),
    },
    ask: orElse(list(ask), () => [])(item.ask, "advice.ask"), cautions: texts(item.cautions, "advice.cautions"),
    generated_by: oneOf(WRITERS)(item.generated_by, "advice.generated_by"), model: orNull(text)(item.model, "advice.model"),
  };
}

export function readChat(value: unknown): ChatResponse {
  const item = record(value, "chat");
  return {
    sentences: list((entry, where) => {
      const sentence = record(entry, where);
      return { text: text(sentence.text, `${where}.text`), facts: orElse(texts, () => [])(sentence.facts, `${where}.facts`) };
    })(item.sentences, "chat.sentences"),
    ask: orElse(list(ask), () => [])(item.ask, "chat.ask"), cannot_answer: flag(item.cannot_answer, "chat.cannot_answer"),
    facts: orElse(list(fact), () => [])(item.facts, "chat.facts"),
    generated_by: oneOf(CHAT_WRITERS)(item.generated_by, "chat.generated_by"), model: orNull(text)(item.model, "chat.model"),
  };
}

/** One "who to ask" entry we stored ourselves, or null when it is not one. */
export function readAsk(value: unknown): Ask | null {
  return attempt((entry) => ask(entry, "ask"), value);
}

/** The value `read` accepts, or null when it does not match. For data we stored ourselves. */
export function attempt<T>(read: (value: unknown) => T, value: unknown): T | null {
  try { return read(value); }
  catch { return null; }
}
