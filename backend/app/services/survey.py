"""Score the career survey: which broad fields a person's answers lean toward.

A versioned exploration heuristic, not a validated psychological assessment. Each scored
statement carries weights for the fields it bears on (``data/survey.v1.json``). A field's
score is the weighted mean of the person's ratings on those statements, rescaled from 1-5
to 0-100. "Not sure yet" answers are left out, never treated as neutral.

Version 1.1 added Technology, Engineering, Science and Arts, which the first survey could
not reach: existing statements were reweighted and four were added (q31 to q34).
Version 1.2 added four either/or work-style questions (q35 to q38). Like learning and
location, they carry no weights: they are shown back to the person, never scored.

**When the answers do not point anywhere, the result says so.** Too few answers, or answers
that are all much the same (every statement "neutral", or every statement "agree"), give
``has_direction: false``, a ``note`` that says we cannot tell yet and what to do next, and
the fields in the catalog's fixed order with no winner. They are never ranked, and never
sorted alphabetically as if that were a ranking.
"""

import json
from pathlib import Path

from app.schemas.survey import CareerSignal, Preference, SurveyResult, SurveySubmission

CATALOG = json.loads(
    (Path(__file__).resolve().parents[1] / "data/survey.v1.json").read_text(encoding="utf-8")
)
SCORED = [q for q in CATALOG["questions"] if q["weights"]]
MIN_ITEMS = 3            # rated statements a field needs before it gets a score
MIN_ANSWERED = 0.6       # share of the scored statements that must be rated
MIN_TOP_SCORE = 60       # the strongest field must reach this
MIN_SPREAD = 10          # and stand at least this far above the weakest
MAX_NAMED = 2            # fields the note names as the strongest
TOO_FEW = ("We cannot tell yet: too many statements were left as \"Not sure yet\" to see a "
           "direction. Answer a few more, or skip the survey and browse the fields or search "
           "for a job that interests you.")
FLAT = ("We cannot tell yet: your answers were much the same across every field, so none "
        "stands out. Try again and use the ends of the scale for the statements that are most "
        "and least like you, or browse the fields and search for a job instead.")


def _join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def score_survey(submission: SurveySubmission) -> SurveyResult:
    answers = submission.answers
    order = {career["id"]: index for index, career in enumerate(CATALOG["careers"])}
    careers = []
    strength: dict[str, int] = {}
    for career in CATALOG["careers"]:
        relevant = [q for q in SCORED
                    if career["id"] in q["weights"] and answers[q["id"]] is not None]
        denominator = sum(q["weights"][career["id"]] for q in relevant)
        numerator = sum((answers[q["id"]] - 1) * q["weights"][career["id"]] for q in relevant)
        score = (round(100 * numerator / (4 * denominator), 1)
                 if len(relevant) >= MIN_ITEMS else None)
        positive = sorted(
            [q for q in relevant if answers[q["id"]] >= 4],
            key=lambda q: (-q["weights"][career["id"]], q["id"]),
        )
        strength[career["id"]] = sum(q["weights"][career["id"]] for q in positive)
        careers.append(
            CareerSignal(
                category=career["id"],
                score=score,
                answered_items=len(relevant),
                reasons=[q["text"] for q in positive[:3]],
            )
        )
    answered = sum(answers[q["id"]] is not None for q in SCORED)
    scores = [career.score for career in careers if career.score is not None]
    enough = answered >= MIN_ANSWERED * len(SCORED) and len(scores) == len(careers)
    has_direction = (enough and max(scores) >= MIN_TOP_SCORE
                     and max(scores) - min(scores) >= MIN_SPREAD)
    if has_direction:
        # Equal scores are broken by how much the person actively agreed with, then by the
        # catalog's order, so a tie is never decided by the alphabet.
        careers.sort(key=lambda c: (-c.score, -strength[c.category], order[c.category]))
        top = [c.category for c in careers if c.score == careers[0].score][:MAX_NAMED]
        if len(top) < MAX_NAMED and careers[1].score >= MIN_TOP_SCORE:
            top.append(careers[1].category)
        note = (f"Your answers lean most toward {_join(top)}. This is a starting point for "
                "exploring, not a verdict: every field stays open to you.")
    else:
        # Insufficient or flat answers must not produce a winner, or anything that looks
        # like a ranking: the fields keep the catalog's order and the note says why.
        careers.sort(key=lambda c: order[c.category])
        note = FLAT if enough else TOO_FEW

    def preferences(section):
        return [
            Preference(question_id=q["id"], text=q["text"], response=answers[q["id"]])
            for q in CATALOG["questions"]
            if q["section"] == section
        ]

    return SurveyResult(
        answered_count=sum(value is not None for value in answers.values()),
        not_sure_count=sum(value is None for value in answers.values()),
        has_direction=has_direction,
        note=note,
        careers=careers,
        learning=preferences("learning"),
        location=preferences("location"),
        work_style=preferences("workstyle"),
    )
