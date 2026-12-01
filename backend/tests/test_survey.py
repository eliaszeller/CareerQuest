import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.repositories.careers import CareerRepository
from app.schemas.survey import QUESTION_COUNT, SurveySubmission
from app.services.survey import CATALOG, score_survey

WORK_STYLE = [q["id"] for q in CATALOG["questions"] if q["section"] == "workstyle"]


def submission(value=3, **overrides):
    # The either/or questions have two options, so they get the first one (or Not sure yet).
    return SurveySubmission(
        version=CATALOG["version"],
        answers={
            **{f"q{i:02}": value for i in range(1, QUESTION_COUNT + 1)},
            **{q: None if value is None else 1 for q in WORK_STYLE},
            **overrides,
        },
    )


@pytest.mark.parametrize("value", [None, 1, 3, 5])
def test_flat_responses_never_pick_arbitrary_winner(value):
    result = score_survey(submission(value))
    assert not result.has_direction
    assert len(result.careers) == 11
    # It says it cannot tell yet, and the fields keep the catalog's order: not a ranking,
    # and not the alphabet standing in for one.
    assert result.note.startswith("We cannot tell yet")
    order = [c.category for c in result.careers]
    assert order == [c["id"] for c in CATALOG["careers"]] and order != sorted(order)
    assert result.answered_count + result.not_sure_count == QUESTION_COUNT


@pytest.mark.parametrize("field", [c["id"] for c in CATALOG["careers"]])
def test_every_field_can_come_out_on_top(field):
    answers = {q["id"]: 5 if q["weights"].get(field, 0) >= 2 else 2
               for q in CATALOG["questions"] if q["weights"]}
    result = score_survey(submission(3, **answers))
    assert result.has_direction and result.careers[0].category == field
    assert field in result.note and result.note.startswith("Your answers lean most toward")


def test_ranked_fields_are_in_score_order_and_ties_follow_the_catalog():
    result = score_survey(submission(3, q31=5, q34=5, q13=1, q19=1))
    assert result.has_direction and result.careers[0].category in result.note
    scores = [c.score for c in result.careers]
    assert scores == sorted(scores, reverse=True)
    # Fields with the same score and the same agreement keep the catalog's order.
    catalog = [c["id"] for c in CATALOG["careers"]]
    for first, second in zip(result.careers, result.careers[1:]):
        if first.score == second.score and first.reasons == second.reasons:
            assert catalog.index(first.category) < catalog.index(second.category)


@pytest.mark.parametrize("bad", [0, 6, True, "3", 2.5])
def test_ratings_are_strict(bad):
    with pytest.raises(ValidationError):
        submission(q01=bad)


def test_exact_question_set_required():
    data = submission().model_dump()
    del data["answers"]["q30"]
    with pytest.raises(ValidationError):
        SurveySubmission(**data)
    data["answers"]["unknown"] = 4
    with pytest.raises(ValidationError):
        SurveySubmission(**data)


def test_preferences_never_change_career_signals():
    first = submission(q13=5, q05=5, q17=4, q12=1, q16=1, q19=1)
    second = first.model_copy(deep=True)
    for i in range(21, 31):  # the learning and location statements
        second.answers[f"q{i:02}"] = 5
    assert score_survey(first).careers == score_survey(second).careers
    assert score_survey(first).location != score_survey(second).location


def test_healthcare_signal_is_explained_and_repeatable():
    data = submission(q13=5, q05=5, q17=4, q12=1, q16=1, q19=1)
    result = score_survey(data)
    assert result == score_survey(data)
    assert result.has_direction
    assert result.careers[0].category == "Healthcare"
    positives = {q["text"] for q in CATALOG["questions"] if data.answers[q["id"]] >= 4}
    assert all(reason in positives for c in result.careers for reason in c.reasons)


def test_sparse_responses_and_unknowns_are_not_neutral():
    result = score_survey(submission(None, q13=5))
    assert not result.has_direction
    assert result.not_sure_count == QUESTION_COUNT - 1
    assert all(c.score is None for c in result.careers)
    assert "too many statements were left" in result.note


def test_catalog_coverage():
    assert len(CATALOG["questions"]) == QUESTION_COUNT == 38
    assert CATALOG["version"] == "careerquest-survey-1.2"
    sizes = {section["id"]: sum(q["section"] == section["id"] for q in CATALOG["questions"])
             for section in CATALOG["sections"]}
    assert sizes == {"people": 5, "self": 5, "technical": 8, "personality": 6, "workstyle": 4,
                     "learning": 5, "location": 5}
    assert [c["id"] for c in CATALOG["careers"]][-4:] == ["Technology", "Engineering",
                                                          "Science", "Arts"]
    for career in CATALOG["careers"]:
        assert sum(career["id"] in q["weights"] for q in CATALOG["questions"]) >= 3


@pytest.mark.parametrize("bad", [0, 3, 5, True])
def test_work_style_answers_stay_within_their_options(bad):
    with pytest.raises(ValidationError):
        submission(**{WORK_STYLE[0]: bad})


def test_work_style_is_shown_back_but_never_scored():
    first = submission(q13=5, q05=5, q17=4, q12=1, q16=1, q19=1)
    second = first.model_copy(deep=True)
    for question in WORK_STYLE:
        second.answers[question] = 2
    one, two = score_survey(first), score_survey(second)
    assert one.careers == two.careers and one.note == two.note
    assert [p.question_id for p in two.work_style] == WORK_STYLE
    assert [p.response for p in two.work_style] == [2] * len(WORK_STYLE)
    work_style = [q for q in CATALOG["questions"] if q["section"] == "workstyle"]
    assert all(not q["weights"] and len(q["options"]) == 2 for q in work_style)


def test_every_field_names_three_example_jobs():
    for career in CATALOG["careers"]:
        assert len(career["roles"]) == 3 == len(set(career["roles"]))
        assert all(role and role == role.strip() for role in career["roles"])


def test_endpoint_and_no_store():
    with TestClient(app) as client:
        response = client.post("/api/v1/survey/results", json=submission().model_dump())
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json()["has_direction"] is False
        assert client.post("/api/v1/survey/results", json={}).status_code == 422


def test_example_jobs_find_their_occupation_in_the_demo_data(demo_db):
    # The results screen sends an example job to the destination search, so each one must be
    # worded the way occupation titles are. The demo data holds six of them.
    repository = CareerRepository(demo_db)
    expected = {"Registered Nurse": "29-1141", "Electrician": "47-2111",
                "Management Analyst": "13-1111", "Accountant": "13-2011",
                "Elementary School Teacher": "25-2021", "Data Scientist": "15-2051"}
    roles = {role for career in CATALOG["careers"] for role in career["roles"]}
    for role, soc in expected.items():
        assert role in roles
        assert soc in [match.soc[:7] for match in repository.search_words(role)]
