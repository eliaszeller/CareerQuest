"""Route tests for /api/v1/pathways (TestClient). Service logic is tested in the other
test_pathways_* files, which do not need FastAPI."""

from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app

client = TestClient(app)
BASE = "/api/v1/pathways"
DS, RN, EL = "15-2051.00", "29-1141.00", "47-2111.00"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
COURSES = [
    {"id": "C1", "code": "BIOL 2401", "title": "Anatomy and Physiology I", "credits": 4,
     "required": False},
    {"id": "C2", "code": "ENGL 1301", "title": "Composition I", "credits": 3, "required": True},
    {"id": "C3", "code": "ARTS 1301", "title": "Art Appreciation", "credits": 3,
     "details": None, "required": False},
]


def _fake_model(monkeypatch, content: str, calls: list | None = None) -> None:
    monkeypatch.setenv("TEXT_MODEL_URL", "http://model.test")
    get_settings.cache_clear()

    def post(url, **kwargs):
        if calls is not None:
            calls.append(kwargs)
        request = httpx.Request("POST", url)
        return httpx.Response(200, request=request,
                              json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr("app.services.text_model.httpx.post", post)


def test_routes_explain_when_data_is_not_built() -> None:
    for path, body in (
        ("destinations", {"skills": []}),
        ("trails", {"soc": DS, "life_stage": "college"}),
        ("advisor", {"soc": DS, "life_stage": "college", "study": "public_in_state",
                     "preference": "balanced", "priorities": [], "skills": []}),
        ("courses/advise", {"soc": DS, "term": "Fall 2026", "courses": COURSES,
                            "completed": [], "load_credits": 12, "skills": []}),
    ):
        response = client.post(f"{BASE}/{path}", json=body)
        assert response.status_code == 503, path
        assert "setup_data.py" in response.json()["detail"]


def test_destinations_general_list_and_search(pathways_db: Path) -> None:
    body = client.post(f"{BASE}/destinations", json={"skills": []}).json()
    assert body["generic"] is True and body["note"]
    assert [card["soc"] for card in body["results"]] == [RN, EL, DS]
    card = body["results"][0]
    assert set(card) == {"soc", "title", "summary", "education", "pay", "outlook", "fit",
                         "salary_check"}
    assert set(card["pay"]) == {"p10", "p25", "median", "p75", "p90", "top_coded", "source",
                                "year"}
    assert card["pay"]["source"] == "bls" and card["pay"]["top_coded"] is False
    assert set(card["education"]) == {"level", "label", "source"}
    assert set(card["outlook"]) == {"growth_pct", "annual_openings", "label"}
    assert card["fit"] == {"score": 0, "reasons": ["General list: not matched to you yet"]}
    assert card["salary_check"] is None
    assert body["source"]["name"].startswith("O*NET")

    found = client.post(f"{BASE}/destinations", json={
        "query": "nurse", "skills": [], "target_salary": 80000, "limit": 5}).json()
    assert found["generic"] is False and found["results"][0]["soc"] == RN
    assert found["results"][0]["salary_check"]["status"] == "typical"
    field = client.post(f"{BASE}/destinations", json={"field": "Technology", "skills": []}).json()
    assert [card["soc"] for card in field["results"]] == [DS]


def test_destinations_validation(pathways_db: Path) -> None:
    assert client.post(f"{BASE}/destinations", json={"field": "Astronaut"}).status_code == 422
    assert client.post(f"{BASE}/destinations", json={"max_education": "phd"}).status_code == 422
    assert client.post(f"{BASE}/destinations", json={"target_salary": 0}).status_code == 422
    assert client.post(f"{BASE}/destinations", json={"unknown": 1}).status_code == 422
    # Nulls and omitted optional fields are both accepted.
    assert client.post(f"{BASE}/destinations", json={
        "query": None, "field": None, "profile_text": None, "skills": [], "survey_scores": None,
        "target_salary": None, "max_education": None, "limit": None}).status_code == 200
    assert client.post(f"{BASE}/destinations", json={}).status_code == 200


def test_trails_shape_and_overrides(pathways_db: Path) -> None:
    response = client.post(f"{BASE}/trails", json={
        "soc": EL, "life_stage": "high_school", "target_salary": 70000})
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"occupation", "trails", "higher_runs", "assumptions", "sources"}
    assert body["occupation"]["soc"] == EL
    assert body["occupation"]["salary_check"]["status"] == "above_typical"
    assert [trail["id"] for trail in body["trails"]] == ["green", "blue"]
    blue = body["trails"][1]
    assert set(blue) == {"id", "rating", "name", "tagline", "generic", "stages", "years_to_start",
                         "workload", "pros", "cons", "best_for", "costs"}
    assert blue["id"] == blue["rating"] == "blue" and blue["generic"] is False
    assert set(blue["stages"][0]) == {"kind", "label", "years", "paid", "note"}
    assert any(stage["paid"] and stage["kind"] == "training" for stage in blue["stages"])
    assert blue["stages"][-1]["kind"] == "licence"
    assert [cost["study"] for cost in blue["costs"]] == [
        "community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit"]
    assert set(blue["costs"][0]) == {"study", "label", "tuition", "living", "estimate", "note"}
    assert blue["costs"][0]["tuition"] == {"low": 0, "high": 0}
    assert blue["years_to_start"] == {"low": 0.0, "high": 0.5}
    assert len(body["sources"]) == 3 and body["assumptions"]

    generic = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "college_years_completed": 2}).json()
    assert [trail["id"] for trail in generic["trails"]] == ["green", "blue", "black"]
    assert all(trail["generic"] for trail in generic["trails"])
    assert generic["trails"][1]["stages"][0]["years"] == {"low": 2.0, "high": 2.0}
    assert generic["occupation"]["salary_check"] is None and generic["higher_runs"] == []

    graduate = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "graduate_or_professional"}).json()
    assert len(graduate["trails"]) == 1 and graduate["trails"][0]["stages"]


def test_trails_errors(pathways_db: Path) -> None:
    assert client.post(f"{BASE}/trails", json={
        "soc": "11-1111.00", "life_stage": "college"}).status_code == 404
    assert client.post(f"{BASE}/trails", json={
        "soc": "bad", "life_stage": "college"}).status_code == 422
    assert client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "retired"}).status_code == 422
    assert client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "college_years_completed": 9}).status_code == 422


def test_trails_work_without_bls(career_db: Path) -> None:
    body = client.post(f"{BASE}/trails", json={"soc": DS, "life_stage": "college"}).json()
    assert body["occupation"]["education"]["source"] == "job_zone"
    assert body["occupation"]["pay"] is None and body["occupation"]["outlook"] is None
    assert len(body["trails"]) == 3


ADVISOR = {"soc": DS, "life_stage": "college", "college_years_completed": 1,
           "target_salary": 120000, "study": "public_in_state", "preference": "easiest",
           "priorities": ["Low debt"], "skills": ["Python"]}


def test_advisor_template(pathways_db: Path) -> None:
    body = client.post(f"{BASE}/advisor", json=ADVISOR).json()
    assert set(body) == {"recommended_trail", "points", "facts", "generated_by", "model"}
    assert body["generated_by"] == "template" and body["model"] is None
    assert body["recommended_trail"] == "green"
    ids = {fact["id"] for fact in body["facts"]}
    assert len(body["points"]) >= 3
    assert all(set(point["facts"]) <= ids for point in body["points"])
    assert set(body["facts"][0]) == {"id", "text"}
    assert client.post(f"{BASE}/advisor", json={**ADVISOR, "soc": "11-1111.00"}).status_code == 404
    assert client.post(f"{BASE}/advisor", json={**ADVISOR, "preference": "luckiest"}
                       ).status_code == 422
    assert client.post(f"{BASE}/advisor", json={**ADVISOR, "study": "abroad"}).status_code == 422


def test_advisor_model_points_are_validated(pathways_db: Path, monkeypatch) -> None:
    calls: list = []
    _fake_model(monkeypatch, '{"recommended_trail": "blue", "points": ['
                '{"text": "The blue trail is the standard pace.", "facts": ["F6"]},'
                '{"text": "Compare it with the green trail before you decide.", '
                '"facts": ["F3", "F6"]},'
                '{"text": "You will get a job paying $999,000.", "facts": ["F6"]}]}', calls)
    body = client.post(f"{BASE}/advisor", json=ADVISOR).json()
    assert body["generated_by"] == "model" and body["recommended_trail"] == "blue"
    assert len(body["points"]) == 2
    assert calls[0]["json"]["max_tokens"] == 900
    assert "headers" not in calls[0]  # no key configured in tests

    _fake_model(monkeypatch, "I cannot help with that.")
    fallback = client.post(f"{BASE}/advisor", json=ADVISOR).json()
    assert fallback["generated_by"] == "template" and fallback["recommended_trail"] == "green"


def test_read_text_needs_no_database() -> None:
    response = client.post(f"{BASE}/courses/read-text", json={
        "text": "BIOL 2401 Anatomy and Physiology I (4 credits)\nENGL 1301 Composition I 3 hrs"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["method"] == "pattern" and body["warnings"] == []
    assert body["courses"] == [
        {"id": "C1", "code": "BIOL 2401", "title": "Anatomy and Physiology I", "credits": 4.0,
         "details": None, "required": False},
        {"id": "C2", "code": "ENGL 1301", "title": "Composition I", "credits": 3.0,
         "details": None, "required": False}]
    empty = client.post(f"{BASE}/courses/read-text", json={"text": "nothing useful"}).json()
    assert empty["courses"] == [] and empty["warnings"]
    assert client.post(f"{BASE}/courses/read-text", json={"text": ""}).status_code == 422
    assert client.post(f"{BASE}/courses/read-text", json={"text": "x" * 20001}).status_code == 422


def test_read_text_uses_the_model_for_prose(monkeypatch) -> None:
    calls: list = []
    _fake_model(monkeypatch, '{"courses": [{"code": null, "title": "organic chemistry", '
                '"credits": 4}, {"code": null, "title": "Made Up Course", "credits": 3}]}', calls)
    body = client.post(f"{BASE}/courses/read-text", json={
        "text": "I could take organic chemistry or maybe a history class"}).json()
    assert body["method"] == "text_model"
    assert [course["title"] for course in body["courses"]] == ["organic chemistry"]
    assert calls[0]["json"]["max_tokens"] == 2000


def test_read_image_validates_the_upload_and_falls_back_without_a_model() -> None:
    ok = client.post(f"{BASE}/courses/read-image", files={"file": ("list.png", PNG, "image/png")})
    assert ok.status_code == 200
    body = ok.json()
    assert body["courses"] == [] and body["method"] == "vision_model"
    assert "Paste the course list as text" in body["warnings"][0]

    not_image = client.post(f"{BASE}/courses/read-image",
                            files={"file": ("list.png", b"%PDF-1.7 not an image", "image/png")})
    assert not_image.status_code == 422 and "PNG, JPG or WebP" in not_image.json()["detail"]
    too_big = client.post(f"{BASE}/courses/read-image", files={
        "file": ("big.png", PNG + b"\x00" * (5 * 1024 * 1024), "image/png")})
    assert too_big.status_code == 413
    assert client.post(f"{BASE}/courses/read-image").status_code == 422


def test_read_image_sends_the_image_to_the_model(monkeypatch) -> None:
    calls: list = []
    _fake_model(monkeypatch, '{"courses": [{"code": "NURS 3320", "title": "Pathophysiology", '
                '"credits": 3}, {"code": "X", "title": "", "credits": 99}]}', calls)
    body = client.post(f"{BASE}/courses/read-image",
                       files={"file": ("list.png", PNG, "image/png")}).json()
    assert body["method"] == "vision_model"
    assert body["courses"] == [{"id": "C1", "code": "NURS 3320", "title": "Pathophysiology",
                                "credits": 3.0, "details": None, "required": False}]
    content = calls[0]["json"]["messages"][1]["content"]
    assert content[1]["image_url"]["url"].startswith("data:image/png;base64,")


ADVISE = {"soc": RN, "trail_rating": "blue", "term": "Fall 2026", "courses": COURSES,
          "completed": [], "load_credits": 12, "skills": []}


def test_course_advice_template(pathways_db: Path) -> None:
    response = client.post(f"{BASE}/courses/advise", json=ADVISE)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"picks", "schedule", "advisor_questions", "cautions", "generated_by",
                         "model"}
    assert body["generated_by"] == "template" and body["model"] is None
    assert [pick["id"] for pick in body["picks"]] == ["C1", "C2", "C3"]
    assert [pick["verdict"] for pick in body["picks"]] == ["priority", "required", "optional"]
    assert set(body["picks"][0]) == {"id", "verdict", "reason", "builds"}
    assert body["picks"][0]["builds"] == ["Medicine and Dentistry"]
    assert body["schedule"] == {"ids": ["C2", "C1", "C3"], "credits": 10.0,
                                "note": body["schedule"]["note"]}
    assert len(body["advisor_questions"]) == 5 and body["cautions"]


def test_course_advice_errors(pathways_db: Path) -> None:
    assert client.post(f"{BASE}/courses/advise", json={**ADVISE, "soc": "11-1111.00"}
                       ).status_code == 404
    assert client.post(f"{BASE}/courses/advise", json={**ADVISE, "load_credits": 30}
                       ).status_code == 422
    assert client.post(f"{BASE}/courses/advise", json={**ADVISE, "courses": []}
                       ).status_code == 422
    duplicate = [COURSES[0], COURSES[0]]
    assert client.post(f"{BASE}/courses/advise", json={**ADVISE, "courses": duplicate}
                       ).status_code == 422
    assert client.post(f"{BASE}/courses/advise", json={**ADVISE, "trail_rating": "red"}
                       ).status_code == 422
    # trail_rating is optional.
    without = {key: value for key, value in ADVISE.items() if key != "trail_rating"}
    assert client.post(f"{BASE}/courses/advise", json=without).status_code == 200
