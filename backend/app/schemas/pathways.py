"""Request and response shapes for /api/v1/pathways.

The contract is docs/pathways-design.md plus the "Part 1" additions in docs/pathways-v2.md.
Optional response fields serialize as JSON null, like the rest of the API. Every request
field added in v2 is optional with a default, so a v1 client keeps working.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import Field as PydanticField
from pydantic import model_validator

from app.schemas.career import SOC_PATTERN, DataSource
from app.schemas.character import LifeStage
from app.schemas.common import StrictModel

EducationLevel = Literal[
    "none", "high_school", "certificate", "some_college", "associate", "bachelors", "masters",
    "doctoral_professional",
]
Rating = Literal["green", "blue", "black"]
# "my_school" is only ever a cost row in a response: it appears when the student gave their
# own school's yearly tuition (custom_tuition). As the advisor's ``study`` it needs that figure.
StudyOption = Literal[
    "community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit",
    "my_school",
]
Living = Literal["campus", "home"]
# The seven survey categories plus Technology, Engineering, Science and Arts (SOC 15, 17, 19, 27).
Field = Literal[
    "Healthcare", "Business", "Education", "Military", "Law", "Trades", "Political",
    "Technology", "Engineering", "Science", "Arts",
]
Preference = Literal["easiest", "cheapest", "fastest", "balanced"]
Verdict = Literal["required", "priority", "good", "optional"]
# The year in high school. College year comes from college_years_completed.
Grade = Literal[9, 10, 11, 12]
MilestoneKind = Literal["class", "exam", "application", "licence", "experience", "money",
                        "backup"]
LoadUnit = Literal["credits", "classes"]
ChatIntent = Literal["this_term", "worth_it", "cost_difference", "real_cost", "major", "backup"]

MAX_SALARY = 2_000_000
MAX_TUITION = 200_000
MAX_COURSES = 40
MAX_COURSE_TEXT = 20_000

Salary = Optional[int]


class Money(StrictModel):
    """Whole dollars. ``low`` and ``high`` are equal when the figure is exact."""

    low: int = PydanticField(ge=0)
    high: int = PydanticField(ge=0)


class Years(StrictModel):
    low: float = PydanticField(ge=0)
    high: float = PydanticField(ge=0)


class Pay(StrictModel):
    """Annual pay. When ``top_coded`` is true the highest figure means "at least"."""

    p10: Optional[int] = None
    p25: Optional[int] = None
    median: Optional[int] = None
    p75: Optional[int] = None
    p90: Optional[int] = None
    top_coded: bool
    source: Literal["bls", "postings"]
    year: Optional[int] = None


class Education(StrictModel):
    level: EducationLevel
    label: str
    source: Literal["bls", "job_zone", "override"]


class SalaryCheck(StrictModel):
    status: Literal["lower", "typical", "above_typical", "top_tenth", "beyond", "unknown"]
    note: str


class Outlook(StrictModel):
    growth_pct: float
    annual_openings: int
    label: str


class Fit(StrictModel):
    score: int = PydanticField(ge=0, le=100)
    reasons: list[str]


class DestinationCard(StrictModel):
    soc: str
    title: str
    summary: str
    education: Education
    pay: Optional[Pay] = None
    outlook: Optional[Outlook] = None
    fit: Fit
    salary_check: Optional[SalaryCheck] = None
    # True when the student searched for this job but it needs more schooling than the limit
    # they set. It is shown, flagged, instead of "no matches".
    over_limit: bool = False


class DestinationsRequest(StrictModel):
    query: Optional[str] = PydanticField(default=None, max_length=80)
    field: Optional[Field] = None
    profile_text: Optional[str] = PydanticField(default=None, max_length=20_000)
    skills: list[str] = PydanticField(default_factory=list, max_length=200)
    survey_scores: Optional[dict[str, float]] = None
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)
    max_education: Optional[EducationLevel] = None
    limit: Optional[int] = PydanticField(default=None, ge=1, le=50)


class DestinationsResponse(StrictModel):
    results: list[DestinationCard]
    generic: bool
    note: str
    source: DataSource


class Stage(StrictModel):
    kind: Literal["school", "training", "work", "exam", "licence", "application"]
    label: str
    years: Years
    paid: bool
    note: Optional[str] = None


class Milestone(StrictModel):
    """One thing to do on a trail. ``id`` is ``kind:key`` and never depends on position, so a
    saved tick stays on the same milestone when the list is recomputed."""

    id: str
    label: str
    # Relative only ("the fall of your senior year", "before applications open").
    timing: str
    kind: MilestoneKind
    # Extra lines, separated by "\n" where there is a short list (the three questions of
    # "try it first").
    detail: Optional[str] = None


class Major(StrictModel):
    name: str
    note: Optional[str] = None


class Ask(StrictModel):
    """A question we cannot answer, and the office that can."""

    who: str
    question: str


class TrailCost(StrictModel):
    study: StudyOption
    label: str
    tuition: Money
    living: Money
    # False when living costs are left out of ``living`` (the student lives at home, would be
    # working during the school stages, or the trail has no school stage). ``living`` is then
    # 0/0 and must be shown as "not counted", never as $0.
    living_counted: bool
    estimate: bool
    note: Optional[str] = None


class Trail(StrictModel):
    id: Rating
    rating: Rating
    name: str
    tagline: str
    generic: bool
    stages: list[Stage] = PydanticField(min_length=1)
    # Years until the first paid work in the field (a paid residency or apprenticeship counts).
    years_to_start: Years
    # Years until full pay for the job, given only when that is later than years_to_start
    # (after residency, after an apprenticeship). Null when they are the same.
    years_to_full_pay: Optional[Years] = None
    # 1 = the least demanding of the trails returned together. Trails that ask the same of
    # the student share a rank.
    effort_rank: int = PydanticField(ge=1)
    workload: str
    pros: list[str]
    cons: list[str]
    best_for: str
    costs: list[TrailCost]
    # Credits in the undergraduate degree this trail is paced by (120 for a bachelor's degree,
    # 60 for an associate degree) and the credits a term its pace assumes (12, 15 or 18).
    # Null when credits do not apply: no such degree is left, or the route is not a paced
    # degree. Progress is worked out in the browser from these and the credits finished.
    credits_total: Optional[int] = None
    credits_per_term: Optional[int] = None
    # What to do next, in order. Always includes "experience:try-it" and
    # "backup:name-a-backup".
    milestones: list[Milestone] = PydanticField(default_factory=list)


class TrailsRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    life_stage: LifeStage
    college_years_completed: Optional[int] = PydanticField(default=None, ge=0, le=8)
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)
    # "home": living costs are not counted on any school stage.
    living: Living = "campus"
    # The student's own school's yearly tuition. Adds a "my_school" cost row to every trail.
    custom_tuition: Optional[int] = PydanticField(default=None, ge=0, le=MAX_TUITION)
    # The year in high school (9 to 12). Only changes the wording and timing of milestones.
    grade: Optional[Grade] = None


class About(StrictModel):
    """"About this job": collapsed on the trail map."""

    # Up to five O*NET task statements, most important first. Empty when the task files
    # were not in the data build: hide "A typical week includes" then.
    tasks: list[str]
    # Majors that commonly lead here (hand-written guidance).
    majors: list[Major]
    # Up to two related occupations at the same or a lower entry-education level.
    fallbacks: list[DestinationCard]
    # Shown beside the majors and the milestones: they are the team's general guidance.
    guidance_note: str


class TrailsResponse(StrictModel):
    occupation: DestinationCard
    trails: list[Trail] = PydanticField(min_length=1)
    higher_runs: list[DestinationCard]
    assumptions: list[str]
    sources: list[DataSource]
    about: About


class AdvisorRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    life_stage: LifeStage
    college_years_completed: Optional[int] = PydanticField(default=None, ge=0, le=8)
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)
    study: StudyOption
    preference: Preference
    priorities: list[str] = PydanticField(default_factory=list, max_length=20)
    skills: list[str] = PydanticField(default_factory=list, max_length=200)
    living: Living = "campus"
    custom_tuition: Optional[int] = PydanticField(default=None, ge=0, le=MAX_TUITION)
    grade: Optional[Grade] = None

    @model_validator(mode="after")
    def my_school_needs_a_figure(self):
        if self.study == "my_school" and self.custom_tuition is None:
            raise ValueError("Give custom_tuition to price the plan at your own school.")
        return self


class AdvisorPoint(StrictModel):
    text: str
    facts: list[str] = PydanticField(min_length=1)


class AdvisorFact(StrictModel):
    id: str
    text: str


class AdvisorResponse(StrictModel):
    recommended_trail: Rating
    points: list[AdvisorPoint]
    facts: list[AdvisorFact]
    generated_by: Literal["model", "template"]
    model: Optional[str] = None


class Course(StrictModel):
    id: str = PydanticField(min_length=1, max_length=12)
    code: Optional[str] = PydanticField(default=None, max_length=40)
    title: str = PydanticField(min_length=1, max_length=120)
    credits: Optional[float] = PydanticField(default=None, ge=0, le=12)
    details: Optional[str] = PydanticField(default=None, max_length=300)
    required: bool = False


class CourseList(StrictModel):
    courses: list[Course]
    method: Literal["vision_model", "text_model", "pattern"]
    warnings: list[str]
    # Courses found but left out because the list was longer than MAX_COURSES. Never silent:
    # a warning says so too.
    dropped: int = PydanticField(default=0, ge=0)


class ReadTextRequest(StrictModel):
    text: str = PydanticField(min_length=1, max_length=MAX_COURSE_TEXT)
    # High school lists have no course codes or credit hours, and are not warned about them.
    life_stage: Optional[LifeStage] = None


class CourseAdviceRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    trail_rating: Optional[Rating] = None
    term: str = PydanticField(max_length=60)
    courses: list[Course] = PydanticField(min_length=1, max_length=MAX_COURSES)
    completed: list[str] = PydanticField(default_factory=list, max_length=200)
    # The student's usual load for a term, in ``load_unit``. High school counts classes;
    # everyone else counts credits. Not needed for the workforce stage, which gets no schedule.
    load: Optional[float] = PydanticField(default=None, ge=1, le=24)
    # Left out, it is "classes" for high school and "credits" otherwise.
    load_unit: Optional[LoadUnit] = None
    # Deprecated: the v1 name for ``load`` in credits. Still read for one release.
    load_credits: Optional[float] = PydanticField(default=None, ge=3, le=24)
    skills: list[str] = PydanticField(default_factory=list, max_length=200)
    # Changes the wording, what is counted and who to ask. Left out, the advice is the
    # college version (and a list with no codes or credits is treated as a school timetable).
    life_stage: Optional[LifeStage] = None

    @model_validator(mode="after")
    def unique_course_ids(self):
        ids = [course.id for course in self.courses]
        if len(set(ids)) != len(ids):
            raise ValueError("Each course needs its own id.")
        return self

    @model_validator(mode="after")
    def settle_load(self):
        stage = getattr(self.life_stage, "value", self.life_stage)
        if self.load is None and self.load_credits is not None:
            self.load, self.load_unit = self.load_credits, "credits"
        if self.load_unit is None:
            self.load_unit = "classes" if stage == "high_school" else "credits"
        if self.load is None and stage != "workforce":
            raise ValueError("Give load: the credits, or the number of classes, you usually "
                             "take in a term.")
        if self.load is not None and self.load_unit == "classes" and self.load > 12:
            raise ValueError("A load in classes can be at most 12.")
        return self


class CoursePick(StrictModel):
    id: str
    verdict: Verdict
    reason: str
    builds: list[str]


class SkippedCourse(StrictModel):
    id: str
    why: str


class CourseSchedule(StrictModel):
    ids: list[str]
    credits: Optional[float] = None
    note: str
    # Courses that ranked at least as high as something scheduled, or that would have been
    # scheduled had they fitted, with the reason each was left out.
    skipped: list[SkippedCourse] = PydanticField(default_factory=list)


class CourseAdvice(StrictModel):
    picks: list[CoursePick]
    schedule: CourseSchedule
    # Questions only the school can answer, each with the office to take it to. Replaces
    # v1's ``advisor_questions`` (a list of strings).
    ask: list[Ask]
    cautions: list[str]
    generated_by: Literal["model", "template"]
    model: Optional[str] = None


class ChatCheckinPick(StrictModel):
    title: str = PydanticField(min_length=1, max_length=160)
    verdict: Verdict


class ChatCheckin(StrictModel):
    """One saved check-in, as the browser holds it: the term and the verdict on each class."""

    term: str = PydanticField(max_length=60)
    picks: list[ChatCheckinPick] = PydanticField(default_factory=list, max_length=MAX_COURSES)


class ChatTurn(StrictModel):
    role: Literal["student", "advisor"]
    text: str = PydanticField(max_length=4000)


class ChatRequest(StrictModel):
    """"Ask about my plan". Exactly one of ``intent`` (a button) or ``question`` (free text).

    The plan is rebuilt on the server from the same fields /trails takes, so the answer's
    numbers are the trail map's numbers. Chat history stays in the browser: the last few
    turns are sent with each question and nothing is stored here.
    """

    soc: str = PydanticField(pattern=SOC_PATTERN)
    life_stage: LifeStage
    college_years_completed: Optional[int] = PydanticField(default=None, ge=0, le=8)
    grade: Optional[Grade] = None
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)
    study: StudyOption
    living: Living = "campus"
    custom_tuition: Optional[int] = PydanticField(default=None, ge=0, le=MAX_TUITION)
    # The trail the student chose. Left out, or no longer offered, the standard trail is used.
    trail_id: Optional[Rating] = None
    # Saved check-ins, oldest first. Only the last three are used.
    checkins: list[ChatCheckin] = PydanticField(default_factory=list, max_length=12)
    # Earlier turns of this conversation, oldest first. Only the last eight are used.
    history: list[ChatTurn] = PydanticField(default_factory=list, max_length=50)
    intent: Optional[ChatIntent] = None
    question: Optional[str] = PydanticField(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def one_of_intent_or_question(self):
        if (self.intent is None) == (self.question is None):
            raise ValueError("Send exactly one of intent or question.")
        return self

    @model_validator(mode="after")
    def my_school_needs_a_figure(self):
        if self.study == "my_school" and self.custom_tuition is None:
            raise ValueError("Give custom_tuition to price the plan at your own school.")
        return self


class ChatSentence(StrictModel):
    text: str
    # Ids of the facts the sentence rests on. Empty for a sentence that states no number,
    # name or requirement.
    facts: list[str]


class ChatResponse(StrictModel):
    sentences: list[ChatSentence]
    # Questions we cannot answer, each with the office that can.
    ask: list[Ask]
    # True when nothing in the plan bears on the question, or it is one we send elsewhere
    # (admission chances, which school, aid amounts, visas, essays).
    cannot_answer: bool
    facts: list[AdvisorFact]
    # "plan": built by code from the plan's facts. "model": written by the model and passed
    # by the validator and the checker.
    generated_by: Literal["model", "plan"]
    model: Optional[str] = None
