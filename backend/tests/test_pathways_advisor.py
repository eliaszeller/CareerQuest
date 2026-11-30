"""Advisor's take: facts, server-built reasons, the template, and the model's ids (fake model).

The stress-test bypass replies are in tests/test_pathways_grounding.py.
"""

from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.pathways.advisor import (
    advise,
    build_reasons,
    collect_facts,
    contradicts,
    template_choice,
    validate_choice,
)
from app.pathways.grounding import grounded, numbers
from app.pathways.plan import trail_plan
from app.pathways.trails import build_trails, override_for
from app.repositories.careers import CareerRepository
from app.schemas.pathways import AdvisorRequest
from app.services.text_model import TextModelUnavailable

OFF = SimpleNamespace(text_model_url="", text_model_name="none")
ON = SimpleNamespace(text_model_url="http://model.test", text_model_name="fake-model")
DS, RN = "15-2051.00", "29-1141.00"


def never(*args, **kwargs):
    raise AssertionError("the model must not be called when it is off")


def down(*args, **kwargs):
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


def reasons_for(plan, req):
    return build_reasons(plan, req, collect_facts(plan, req))


def ids_for(reasons, trail: str, *kinds: str) -> list[str]:
    """The first reason id of each kind that may be used with ``trail``."""
    return [next(r.id for r in reasons if r.kind == kind and r.trail in (trail, None))
            for kind in kinds]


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
    assert "Effort rank 1 of 3 (1 is the least demanding)" in text
    assert "in college with 1 college year completed" in text
    assert "a balance of time, cost and effort" in text
    assert "Low debt, Stay near family" in text


def test_nothing_is_sent_as_the_students_priorities_unless_they_chose_some(plan) -> None:
    """Stress test M13: default priorities were reported as "Their stated priorities"."""
    text = "\n".join(fact.text for fact in collect_facts(plan, request(priorities=[])))
    assert "stated priorities" not in text
    assert AdvisorRequest(soc=DS, life_stage="college", study="public_in_state",
                          preference="balanced").priorities == []


def test_reasons_are_built_by_the_server_and_tied_to_trails(plan) -> None:
    facts = collect_facts(plan, request(preference="fastest"))
    reasons = build_reasons(plan, request(preference="fastest"), facts)
    assert [reason.id for reason in reasons] == [f"R{i}" for i in range(1, len(reasons) + 1)]
    known = {fact.id for fact in facts}
    for reason in reasons:
        assert reason.facts and set(reason.facts) <= known
        assert reason.trail in ("green", "blue", "black", None)
        if reason.trail and reason.kind != "check":
            assert f"{reason.trail} trail" in reason.text or "only trail" in reason.text
    for trail in ("green", "blue", "black"):
        kinds = {reason.kind for reason in reasons if reason.trail == trail}
        assert {"fit", "time", "cost", "load", "plus", "minus", "trade-off", "check"} <= kinds
    # The fit sentence carries the figures, so it is an answer, not "read its workload line".
    fits = {r.trail: r.text for r in reasons if r.kind == "fit"}
    assert fits["black"] == ("You asked for the fastest route: the black trail takes about 2.25 "
                             "to 2.62 years to the first paid work in the field, the soonest "
                             "of these trails.")
    assert fits["green"] == ("You asked for the fastest route. The green trail takes about "
                             "3.75 years to the first paid work in the field; the black trail "
                             "takes about 2.25 to 2.62 years.")
    assert any(r.kind == "target" and r.trail is None for r in reasons)


def test_template_follows_the_preference(plan) -> None:
    for preference, expected in (("easiest", "green"), ("fastest", "black"),
                                 ("balanced", "blue"), ("cheapest", "black")):
        result = advise(OFF, plan, request(preference=preference), chat=never)
        assert result.generated_by == "template" and result.model is None
        assert result.recommended_trail == expected, preference
        ids = {fact.id for fact in result.facts}
        assert 3 <= len(result.points) <= 4
        assert all(point.facts and set(point.facts) <= ids for point in result.points)
        assert f"the {expected} trail" in result.points[0].text.casefold()
        assert result.points[1].text.startswith("Against the ")
        assert "Before committing" in result.points[2].text
        assert len({point.text for point in result.points}) == len(result.points)
    easiest = advise(OFF, plan, request(preference="easiest"), chat=never).points[0].text
    assert easiest.startswith("You asked for the easiest route to keep up with: the green "
                              "trail is the least demanding of these trails.")
    # "Balanced" does not claim the student asked for anything (stress test M26).
    balanced = advise(OFF, plan, request(preference="balanced"), chat=never).points[0].text
    assert "asked" not in balanced and "standard route" in balanced
    trade = advise(OFF, plan, request(preference="fastest"), chat=never).points[1].text
    assert "2.25 to 2.62 years" in trade and "against 3 years" in trade and "$" in trade


def test_easiest_follows_effort_rank_not_the_colour(pathways_db: Path) -> None:
    """Stress test M26: "easiest" recommended the nursing ADN because it is green, though it
    was slower for a sophomore and its own workload line said it was not easier."""
    repo = CareerRepository(pathways_db)
    plan = trail_plan(repo, RN, "college", 2)
    assert {trail.id: trail.effort_rank for trail in plan.trails} == {"green": 1, "blue": 1}
    result = advise(OFF, plan, request(soc=RN, college_years_completed=2, target_salary=None,
                                       preference="easiest"), chat=never)
    assert result.recommended_trail == "blue"  # same load, less school left
    assert result.points[0].text.startswith(
        "You asked for the easiest route to keep up with. No trail here is a lighter load "
        "than another: the blue trail asks about as much as the green trail.")
    assert "$23,900 against $8,300 to $12,450" in result.points[1].text
    for trails in (plan.trails, build_trails("bachelors"), build_trails("masters"),
                   build_trails("doctoral_professional", "", "college", 4,
                                override_for("29-1216.00"))):
        choice = template_choice(trails, "easiest", "public_in_state")
        assert choice.effort_rank == min(trail.effort_rank for trail in trails)


def test_template_choice_rules_on_overrides() -> None:
    electrician = build_trails("high_school", "Apprenticeship", "high_school", 0,
                               override_for("47-2111.00"))
    assert template_choice(electrician, "cheapest", "public_in_state").id == "blue"
    assert template_choice(electrician, "fastest", "public_in_state").id == "blue"
    assert template_choice(electrician, "balanced", "public_in_state").id == "blue"
    only = build_trails("bachelors", "", "graduate_or_professional")
    for preference in ("easiest", "cheapest", "fastest", "balanced"):
        assert template_choice(only, preference, "private_nonprofit").id == "blue"


def test_single_trail_template_still_has_grounded_points(pathways_db: Path) -> None:
    plan = trail_plan(CareerRepository(pathways_db), DS, "graduate_or_professional")
    result = advise(OFF, plan, request(college_years_completed=None, target_salary=None,
                                       life_stage="graduate_or_professional"), chat=never)
    assert result.recommended_trail == "blue" and len(result.points) >= 2
    assert "only trail" in result.points[0].text and "only trail" in result.points[1].text


def test_model_ids_become_server_sentences(plan) -> None:
    req = request(preference="balanced")
    reasons = reasons_for(plan, req)
    by_id = {reason.id: reason for reason in reasons}
    picked = ids_for(reasons, "blue", "time", "trade-off", "check")
    seen: dict = {}

    def chat(settings, system, user, max_tokens=700, images=None):
        seen.update(system=system, user=user, max_tokens=max_tokens)
        return {"recommended_trail": "blue", "reasons": picked}

    result = advise(ON, plan, req, chat=chat)
    assert result.generated_by == "model" and result.model == "fake-model"
    assert result.recommended_trail == "blue"
    # The fit sentence leads, then the model's reasons in the model's order.
    fit = next(r for r in reasons if r.kind == "fit" and r.trail == "blue")
    assert [point.text for point in result.points] == [
        fit.text, *[by_id[i].text for i in picked]]
    assert [point.facts for point in result.points][1:] == [list(by_id[i].facts) for i in picked]
    # The model is shown the reasons with their ids, and asked for ids only.
    assert seen["max_tokens"] == 300
    assert "Trail ids you may recommend: green, blue, black" in seen["user"]
    assert f"{picked[0]} | blue | time | " in seen["user"]
    assert "<skills>Python</skills>" in seen["user"]
    assert '"reasons": ["R1"' in seen["system"] and "Do not write sentences" in seen["system"]
    # Text sent beside the ids is not read at all.
    noisy = advise(ON, plan, req, chat=lambda *a, **k: {
        "recommended_trail": "blue", "reasons": picked, "points": [{"text": "Guaranteed job!"}],
        "note": "Apply to Stanford.", "text": "$999,000"})
    assert [point.text for point in noisy.points] == [point.text for point in result.points]


@pytest.mark.parametrize("reply", [
    {},                                                           # nothing
    {"recommended_trail": "blue"},                                # no reasons
    {"recommended_trail": "purple", "reasons": ["R1", "R2", "R3"]},
    {"recommended_trail": "Blue", "reasons": ["R1", "R2", "R3"]},  # ids are exact
    {"recommended_trail": ["blue"], "reasons": ["R1", "R2", "R3"]},
    {"recommended_trail": "blue", "reasons": "R1, R2, R3"},
    {"recommended_trail": "blue", "reasons": ["R999", "R998", "R997"]},
    {"recommended_trail": "blue", "reasons": [1, 2, 3]},
    {"recommended_trail": "blue", "reasons": [{"text": "The blue trail is best."}] * 3},
    {"recommended_trail": "blue", "reasons": ["The blue trail is the standard pace."] * 3},
    {"recommended_trail": "blue", "points": [{"text": "Old shape.", "facts": ["F6"]}] * 3},
])
def test_anything_but_valid_ids_falls_back_to_the_template(plan, reply) -> None:
    result = advise(ON, plan, request(), chat=lambda *a, **k: reply)
    assert result.generated_by == "template" and result.model is None
    assert result.recommended_trail == "blue"
    assert result == advise(OFF, plan, request(), chat=never)


def test_reasons_must_belong_to_the_recommended_trail_and_number_three(plan) -> None:
    req = request()
    reasons = reasons_for(plan, req)
    blue = ids_for(reasons, "blue", "time", "cost", "check")
    green = [r.id for r in reasons if r.trail == "green"][:3]
    assert validate_choice({"recommended_trail": "blue", "reasons": blue}, plan, req, reasons)
    # Another trail's reasons, too few, or one bad id among good ones: all refused whole.
    for bad in (green, blue[:2], [blue[0]] * 9, [*blue, "R0"], [*blue, None],
                [*blue[:2], green[0]]):
        assert validate_choice({"recommended_trail": "blue", "reasons": bad}, plan, req,
                               reasons) is None, bad
    # More than four is trimmed, repeats are dropped, and "any trail" reasons are allowed.
    target = next(r.id for r in reasons if r.trail is None)
    extra = [r.id for r in reasons if r.trail == "blue" and r.kind in ("plus", "minus")]
    trail, picked = validate_choice(
        {"recommended_trail": "blue", "reasons": [target, *blue, blue[0], *extra]}, plan, req,
        reasons)
    assert trail.id == "blue" and len(picked) == 4 and picked[0].kind == "fit"
    assert picked[1].id == target and len({r.id for r in picked}) == 4


def test_a_pick_that_contradicts_the_preference_is_rejected(plan) -> None:
    by_id = {trail.id: trail for trail in plan.trails}
    # green is the slowest, blue ties green for the dearest tuition, black is the most demanding.
    assert contradicts(by_id["green"], plan.trails, "fastest", "public_in_state")
    assert not contradicts(by_id["blue"], plan.trails, "fastest", "public_in_state")
    assert contradicts(by_id["black"], plan.trails, "easiest", "public_in_state")
    assert not contradicts(by_id["green"], plan.trails, "cheapest", "public_in_state")
    assert not any(contradicts(trail, plan.trails, "balanced", "public_in_state")
                   for trail in plan.trails)
    assert not contradicts(by_id["blue"], [by_id["blue"]], "fastest", "public_in_state")

    for preference, worst, fine in (("fastest", "green", "blue"), ("easiest", "black", "blue")):
        req = request(preference=preference)
        reasons = reasons_for(plan, req)
        bad = advise(ON, plan, req, chat=lambda *a, r=reasons, w=worst, **k: {
            "recommended_trail": w, "reasons": ids_for(r, w, "time", "cost", "check")})
        assert bad.generated_by == "template" and bad.recommended_trail != worst
        ok = advise(ON, plan, req, chat=lambda *a, r=reasons, f=fine, **k: {
            "recommended_trail": f, "reasons": ids_for(r, f, "time", "cost", "check")})
        assert ok.generated_by == "model" and ok.recommended_trail == fine
        # The lead sentence is honest that this is not the best trail on that measure.
        assert ok.points[0].text.startswith("You asked for the ")
        assert "soonest" not in ok.points[0].text and "least demanding of" not in ok.points[0].text


def test_model_failure_uses_the_template(plan) -> None:
    result = advise(ON, plan, request(preference="fastest"), chat=down)
    assert result.generated_by == "template" and result.recommended_trail == "black"


def test_living_and_own_tuition_reach_the_advice(pathways_db: Path) -> None:
    repo = CareerRepository(pathways_db)
    home = trail_plan(repo, DS, "college", 1, None, "home", 9000)
    req = request(target_salary=None, study="my_school", living="home", custom_tuition=9000,
                  preference="cheapest")
    result = advise(OFF, home, req, chat=never)
    text = "\n".join(fact.text for fact in result.facts)
    assert "cost (Your school, at the yearly tuition you entered): tuition $27,000" in text
    assert "living costs not counted" in text
    cost = next(r for r in build_reasons(home, req, result.facts)
                if r.kind == "cost" and r.trail == "blue")
    assert cost.text.endswith("living costs are not counted in that.")
    with pytest.raises(ValidationError):
        request(study="my_school")  # needs the student's figure
