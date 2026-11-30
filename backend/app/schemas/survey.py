from typing import Annotated, Literal, Optional

from pydantic import Field, model_validator

from app.schemas.common import StrictModel

# Version 1.1 added the last four, which the first survey could not reach.
CareerCategory = Literal[
    "Healthcare", "Business", "Education", "Military", "Law", "Trades", "Political",
    "Technology", "Engineering", "Science", "Arts",
]
SURVEY_VERSION = "careerquest-survey-1.1"
QUESTION_COUNT = 34
Rating = Annotated[int, Field(strict=True, ge=1, le=5)]


class SurveySubmission(StrictModel):
    version: Literal["careerquest-survey-1.1"]
    answers: dict[str, Optional[Rating]]

    @model_validator(mode="after")
    def complete_question_set(self):
        if set(self.answers) != {f"q{i:02}" for i in range(1, QUESTION_COUNT + 1)}:
            raise ValueError(f"Answer each of the {QUESTION_COUNT} questions, or choose Not "
                             "sure yet.")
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
    version: Literal["careerquest-survey-1.1"] = SURVEY_VERSION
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
