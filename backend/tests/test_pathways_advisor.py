"""Advisor's take: facts, template choices, and validation of model output (fake model)."""

from pathlib import Path
from types import SimpleNamespace

import pytest

from app.pathways.advisor import advise, collect_facts, template_choice, validate_points
from app.pathways.grounding import grounded, numbers
from app.pathways.plan import trail_plan
from app.pathways.trails import build_trails, override_for
from app.repositories.careers import CareerRepository
from app.schemas.pathways import AdvisorFact, AdvisorRequest
from app.services.text_model import TextModelUnavailable

OFF = SimpleNamespace(text_model_url="", text_model_name="none")
ON = SimpleNamespace(text_model_url="http://model.test", text_model_name="fake-model")
DS = "15-2051.00"


def never(*args, **kwargs):
    raise TextModelUnavailable("off")


def request(**changes) -> AdvisorRequest:
    fields = {"soc": DS, "life_stage": "college", "college_years_completed": 1,
              "target_salary": 120000, "study": "public_in_state", "preference": "balanced",
              "priorities": ["Low debt", "Stay near family"], "skills": ["Python"]}
    fields.update(changes)
    return AdvisorRequest(**fields)


@pytest.fixture
def plan(pathways_db: Path):
    return trail_plan(CareerRepository(pathways_db), DS, "college", 1, 120000)


def test_numbers_and_grounding() -> None:
    assert numbers("Tuition is $47,800 over 4 years (F3), see C12.") == {"47800", "4"}
    assert numbers("It takes three more years and 4.0 credits.") == {"3", "4"}
    assert numbers("One thing to verify.") == set()
    assert grounded("About 4 years.", "Full-time, 4 years")
    assert not grounded("About four years.", "Full-time, 5 years")
    assert not grounded("Pay is $80K.", "Median $80,000")


def test_facts_cover_pay_trails_costs_and_the_student(plan) -> None:
    facts = collect_facts(plan, request())
    assert [fact.id for fact in facts] == [f"F{i}" for i in range(1, len(facts) + 1)]
    text = "\n".join(fact.text for fact in facts)
    assert "Destination: Data Scientists" in text
    assert "median $110,000" in text and "90th percentile $180,000" in text
    assert "Pay target check: Your $120,000 target is above typical" in text
    for trail in ("green", "blue", "black"):
        assert f"Trail {trail} (" in text and f"Trail {trail} cost (In-state public" in text
    assert "tuition $35,850" in text  # three remaining years at the in-state price
    assert "in college with 1 college year completed" in text
    assert "a balance of time, cost and effort" in text
    assert "Low debt, Stay near family" in text


def test_template_follows_the_preference(plan) -> None:
    for preference, expected in (("easiest", "green"), ("fastest", "black"),
                                 ("balanced", "blue")):
        result = advise(OFF, plan, request(preference=preference), chat=never)
        assert result.generated_by == "template" and result.model is None
        assert result.recommended_trail == expected
        ids = {fact.id for fact in result.facts}
        assert 3 <= len(result.points) <= 5
        assert all(point.facts and set(point.facts) <= ids for point in result.points)
        assert f"The {expected} trail" in result.points[0].text
        assert "trade-off" in result.points[1].text
    # Cheapest: tuition is by credit, so blue and green tie on tuition and blue has fewer
    # years of living costs; the accelerated trail's low end is cheaper still.
    assert advise(OFF, plan, request(preference="cheapest"), chat=never
                  ).recommended_trail == "black"


def test_template_choice_rules_on_overrides() -> None:
    electrician = build_trails("high_school", "Apprenticeship", "high_school", 0,
                               override_for("47-2111.00"))
    assert template_choice(electrician, "cheapest", "public_in_state").id == "blue"
    assert template_choice(electrician, "fastest", "public_in_state").id == "blue"
    assert template_choice(electrician, "easiest", "public_in_state").id == "green"
    only = build_trails("bachelors", "", "graduate_or_professional")
    for preference in ("easiest", "cheapest", "fastest", "balanced"):
        assert template_choice(only, preference, "private_nonprofit").id == "blue"


def test_single_trail_template_still_has_grounded_points(pathways_db: Path) -> None:
    plan = trail_plan(CareerRepository(pathways_db), DS, "graduate_or_professional")
    result = advise(OFF, plan, request(college_years_completed=None, target_salary=None,
                                       life_stage="graduate_or_professional"), chat=never)
    assert result.recommended_trail == "blue" and len(result.points) >= 2
    assert "only trail" in result.points[1].text


def test_model_answer_is_used_when_grounded(plan) -> None:
    facts = collect_facts(plan, request())
    blue = next(f.id for f in facts if f.text.startswith("Trail blue ("))
    cost = next(f.id for f in facts if f.text.startswith("Trail blue cost"))
    green = next(f.id for f in facts if f.text.startswith("Trail green ("))
    wants = next(f.id for f in facts if f.text.startswith("The student wants"))
    calls = []

    def chat(settings, system, user, max_tokens=700, images=None):
        calls.append((system, user, max_tokens))
        return {"recommended_trail": "blue", "points": [
            {"text": "The blue trail fits because you want balance and it is the standard pace.",
             "facts": [blue, wants]},
            {"text": "Against the green trail you give up breathing room but finish sooner.",
             "facts": [blue, green, "F99"]},
            {"text": "Tuition comes to $35,850 before aid, so run each net price calculator.",
             "facts": [cost]},
            {"text": "Tuition is only $9,000 a year.", "facts": [cost]},      # invented number
            {"text": "You will get a job if you follow this.", "facts": [blue]},  # a promise
            {"text": "This route is guaranteed to pay off.", "facts": [blue]},    # a promise
            {"text": "It takes twelve years in all.", "facts": [blue]},           # number word
            {"text": "No citation here."},
        ]}

    result = advise(ON, plan, request(), chat=chat)
    assert result.generated_by == "model" and result.model == "fake-model"
    assert result.recommended_trail == "blue"
    assert [point.facts for point in result.points] == [[blue, wants], [blue, green], [cost]]
    system, user, max_tokens = calls[0]
    assert "Use only the numbered facts" in system and "recommended_trail" in system
    assert "Trail ids you may recommend: green, blue, black" in user
    assert "F1. Destination: Data Scientists" in user and "<skills>Python</skills>" in user


def test_ungrounded_model_answers_fall_back_to_the_template(plan) -> None:
    def unknown_trail(*args, **kwargs):
        return {"recommended_trail": "purple", "points": [
            {"text": "Good choice.", "facts": ["F1"]}, {"text": "Check it.", "facts": ["F2"]}]}

    def one_point(*args, **kwargs):
        return {"recommended_trail": "green", "points": [
            {"text": "Good choice.", "facts": ["F1"]},
            {"text": "It always works out.", "facts": ["F1"]}]}

    def garbage(*args, **kwargs):
        return {"recommended_trail": ["blue"], "points": "none"}

    for chat in (unknown_trail, one_point, garbage, never):
        result = advise(ON, plan, request(), chat=chat)
        assert result.generated_by == "template" and result.recommended_trail == "blue"
        assert len(result.points) >= 3


def test_validate_points_limits() -> None:
    facts = [AdvisorFact(id="F1", text="Full-time, 4 years."),
             AdvisorFact(id="F2", text="Tuition $47,800.")]
    raw = [{"text": f"Point {letter} is fine.", "facts": ["F1"]} for letter in "abcdefgh"]
    assert len(validate_points(raw, facts)) == 5
    assert validate_points([{"text": "x" * 401, "facts": ["F1"]}], facts) == []
    assert validate_points([{"text": "It never fails.", "facts": ["F1"]}], facts) == []
    assert validate_points([{"text": "Costs $47,800.", "facts": ["F1"]}], facts) == []
    assert validate_points([{"text": "Costs $47,800.", "facts": ["F2", "F2"]}], facts)[0].facts \
        == ["F2"]
    assert validate_points(None, facts) == []
