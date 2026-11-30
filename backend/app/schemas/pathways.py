"""Request and response shapes for /api/v1/pathways. The contract is docs/pathways-design.md.

Optional response fields serialize as JSON null, like the rest of the API.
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
StudyOption = Literal[
    "community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit"
]
# The seven survey categories plus Technology, Engineering, Science and Arts (SOC 15, 17, 19, 27).
Field = Literal[
    "Healthcare", "Business", "Education", "Military", "Law", "Trades", "Political",
    "Technology", "Engineering", "Science", "Arts",
]
Preference = Literal["easiest", "cheapest", "fastest", "balanced"]
Verdict = Literal["required", "priority", "good", "optional"]

MAX_SALARY = 2_000_000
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
    kind: Literal["school", "training", "work", "exam", "licence"]
    label: str
    years: Years
    paid: bool
    note: Optional[str] = None


class TrailCost(StrictModel):
    study: StudyOption
    label: str
    tuition: Money
    living: Money
    estimate: bool
    note: Optional[str] = None


class Trail(StrictModel):
    id: Rating
    rating: Rating
    name: str
    tagline: str
    generic: bool
    stages: list[Stage] = PydanticField(min_length=1)
    years_to_start: Years
    workload: str
    pros: list[str]
    cons: list[str]
    best_for: str
    costs: list[TrailCost]


class TrailsRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    life_stage: LifeStage
    college_years_completed: Optional[int] = PydanticField(default=None, ge=0, le=8)
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)


class TrailsResponse(StrictModel):
    occupation: DestinationCard
    trails: list[Trail] = PydanticField(min_length=1)
    higher_runs: list[DestinationCard]
    assumptions: list[str]
    sources: list[DataSource]


class AdvisorRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    life_stage: LifeStage
    college_years_completed: Optional[int] = PydanticField(default=None, ge=0, le=8)
    target_salary: Salary = PydanticField(default=None, ge=1, le=MAX_SALARY)
    study: StudyOption
    preference: Preference
    priorities: list[str] = PydanticField(default_factory=list, max_length=20)
    skills: list[str] = PydanticField(default_factory=list, max_length=200)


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


class ReadTextRequest(StrictModel):
    text: str = PydanticField(min_length=1, max_length=MAX_COURSE_TEXT)


class CourseAdviceRequest(StrictModel):
    soc: str = PydanticField(pattern=SOC_PATTERN)
    trail_rating: Optional[Rating] = None
    term: str = PydanticField(max_length=60)
    courses: list[Course] = PydanticField(min_length=1, max_length=MAX_COURSES)
    completed: list[str] = PydanticField(default_factory=list, max_length=200)
    load_credits: float = PydanticField(ge=3, le=24)
    skills: list[str] = PydanticField(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def unique_course_ids(self):
        ids = [course.id for course in self.courses]
        if len(set(ids)) != len(ids):
            raise ValueError("Each course needs its own id.")
        return self


class CoursePick(StrictModel):
    id: str
    verdict: Verdict
    reason: str
    builds: list[str]


class CourseSchedule(StrictModel):
    ids: list[str]
    credits: Optional[float] = None
    note: str


class CourseAdvice(StrictModel):
    picks: list[CoursePick]
    schedule: CourseSchedule
    advisor_questions: list[str]
    cautions: list[str]
    generated_by: Literal["model", "template"]
    model: Optional[str] = None
