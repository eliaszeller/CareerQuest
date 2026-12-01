import json
from pathlib import Path
from typing import Annotated, Literal, Optional

from pydantic import Field, model_validator

from app.schemas.common import StrictModel

# Version 1.1 added the last four, which the first survey could not reach.
CareerCategory = Literal[
    "Healthcare", "Business", "Education", "Military", "Law", "Trades", "Political",
    "Technology", "Engineering", "Science", "Arts",
]
SURVEY_VERSION = "careerquest-survey-1.2"
QUESTION_COUNT = 38
Rating = Annotated[int, Field(strict=True, ge=1, le=5)]
# Version 1.2 added either/or work-style questions (q35 to q38). Their answer is the
# 1-based position of the chosen option, so it may not go past the number of options.
OPTION_COUNTS = {
    q["id"]: len(q["options"])
    for q in json.loads((Path(__file__).resolve().parents[1] / "data/survey.v1.json")
                        .read_text(encoding="utf-8"))["questions"]
    if "options" in q
}


class SurveySubmission(StrictModel):
    version: Literal["careerquest-survey-1.2"]
    answers: dict[str, Optional[Rating]]

    @model_validator(mode="after")
    def complete_question_set(self):
        if set(self.answers) != {f"q{i:02}" for i in range(1, QUESTION_COUNT + 1)}:
            raise ValueError(f"Answer each of the {QUESTION_COUNT} questions, or choose Not "
                             "sure yet.")
        for question, count in OPTION_COUNTS.items():
            if (self.answers[question] or 0) > count:
                raise ValueError(f"{question} has {count} options: answer 1 to {count}, or "
                                 "choose Not sure yet.")
        return self


class CareerSignal(StrictModel):
    category: CareerCategory
    score: Optional[float]
    answered_items: int
    reasons: list[str]


class Preference(StrictModel):
    question_id: str
    text: str
    response: Optional[int]


class SurveyResult(StrictModel):
    version: Literal["careerquest-survey-1.2"] = SURVEY_VERSION
    answered_count: int
    not_sure_count: int
    has_direction: bool
    # One or two sentences to show above the fields. With a direction: which fields the
    # answers lean toward. Without one: that we cannot tell yet, why, and what to do next.
    # The fields are then in the catalog's fixed order, which is not a ranking.
    note: str
    careers: list[CareerSignal]
    learning: list[Preference]
    location: list[Preference]
    # The either/or answers, kept apart from the career signals like learning and location.
    # ``response`` is the chosen option's position (1 or 2), or None for Not sure yet.
    work_style: list[Preference]
