"""Route tests for /api/v1/pathways (TestClient). Service logic is tested in the other
test_pathways_* files, which do not need FastAPI."""

from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.pathways.advisor import build_reasons, collect_facts
from app.pathways.plan import trail_plan
from app.repositories.careers import CareerRepository
from app.schemas.pathways import AdvisorRequest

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
                         "salary_check", "over_limit"}
    assert card["over_limit"] is False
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


def test_destinations_search_is_whole_word_and_flags_what_the_limit_hides(pathways_db: Path
                                                                          ) -> None:
    abbreviation = client.post(f"{BASE}/destinations", json={"query": "RN"}).json()
    assert [card["soc"] for card in abbreviation["results"]] == [RN]
    hidden = client.post(f"{BASE}/destinations", json={
        "query": "nurse", "max_education": "high_school"}).json()
    assert [card["soc"] for card in hidden["results"]] == [RN]
    assert hidden["results"][0]["over_limit"] is True
    assert "more schooling than your limit" in hidden["note"]
    wildcard = client.post(f"{BASE}/destinations", json={"query": "%%"}).json()
    assert wildcard["results"] == [] and wildcard["generic"] is False
    short = client.post(f"{BASE}/destinations", json={"query": "n"}).json()
    assert short["generic"] is True and short["note"].startswith("Type at least two letters")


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
                         "years_to_full_pay", "effort_rank", "workload", "pros", "cons",
                         "best_for", "costs"}
    assert blue["id"] == blue["rating"] == "blue" and blue["generic"] is False
    assert set(blue["stages"][0]) == {"kind", "label", "years", "paid", "note"}
    assert [stage["kind"] for stage in blue["stages"]] == ["application", "training", "licence"]
    assert any(stage["paid"] and stage["kind"] == "training" for stage in blue["stages"])
    assert [cost["study"] for cost in blue["costs"]] == [
        "community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit"]
    assert set(blue["costs"][0]) == {"study", "label", "tuition", "living", "living_counted",
                                     "estimate", "note"}
    assert blue["costs"][0]["tuition"] == {"low": 0, "high": 0}
    assert blue["costs"][0]["living_counted"] is False
    # Paid from the start of the apprenticeship; a journeyman's pay when it ends.
    assert blue["years_to_start"] == {"low": 0.0, "high": 0.5}
    assert blue["years_to_full_pay"] == {"low": 4.0, "high": 5.5}
    assert isinstance(blue["effort_rank"], int) and blue["effort_rank"] >= 1
    assert len(body["sources"]) == 3 and body["assumptions"]

    generic = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "college_years_completed": 2}).json()
    assert [trail["id"] for trail in generic["trails"]] == ["green", "blue", "black"]
    assert all(trail["generic"] for trail in generic["trails"])
    assert generic["trails"][1]["stages"][0]["years"] == {"low": 2.0, "high": 2.0}
    assert generic["trails"][1]["name"] == "About 2 more years, full-time"
    assert [trail["effort_rank"] for trail in generic["trails"]] == [1, 2, 3]
    assert all(trail["years_to_full_pay"] is None for trail in generic["trails"])
    assert all(cost["living_counted"] for cost in generic["trails"][1]["costs"])
    assert generic["occupation"]["salary_check"] is None and generic["higher_runs"] == []

    graduate = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "graduate_or_professional"}).json()
    assert len(graduate["trails"]) == 1 and graduate["trails"][0]["stages"]


def test_trails_living_at_home_and_own_tuition(pathways_db: Path) -> None:
    body = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "college_years_completed": 2, "living": "home",
        "custom_tuition": 9000}).json()
    blue = body["trails"][1]
    assert [cost["study"] for cost in blue["costs"]] == [
        "community_college_start", "public_in_state", "public_out_of_state", "private_nonprofit",
        "my_school"]
    for cost in blue["costs"]:
        assert cost["living_counted"] is False and cost["living"] == {"low": 0, "high": 0}
        assert "Living at home" in cost["note"]
    assert blue["costs"][-1]["tuition"] == {"low": 18000, "high": 18000}
    assert any("$9,000 a year" in line for line in body["assumptions"])
    # Both fields are optional: a v1 request body still works and gets no extra row.
    plain = client.post(f"{BASE}/trails", json={"soc": DS, "life_stage": "college"}).json()
    assert len(plain["trails"][1]["costs"]) == 4
    assert client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "living": "abroad"}).status_code == 422
    assert client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "custom_tuition": -1}).status_code == 422

    nurse = client.post(f"{BASE}/trails", json={
        "soc": RN, "life_stage": "college", "college_years_completed": 2}).json()
    kinds = [stage["kind"] for stage in nurse["trails"][1]["stages"]]
    assert kinds == ["application", "school", "exam", "licence"]
    assert nurse["trails"][0]["years_to_start"] == nurse["trails"][1]["years_to_start"] == {
        "low": 2.0, "high": 3.25}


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


def test_advisor_model_picks_from_server_reasons(pathways_db: Path, monkeypatch) -> None:
    # The same plan and reasons the route will build, to know which ids exist.
    request = AdvisorRequest(**ADVISOR)
    plan = trail_plan(CareerRepository(pathways_db), DS, "college", 1, 120000)
    reasons = build_reasons(plan, request, collect_facts(plan, request))
    green = [reason for reason in reasons if reason.trail == "green"]
    picked = [reason.id for reason in green if reason.kind in ("time", "trade-off", "check")][:3]
    assert len(picked) == 3
    calls: list = []
    content = ('{"recommended_trail": "green", "reasons": ' + str(picked).replace("'", '"')
               + ', "points": [{"text": "You will get a job paying $999,000.", "facts": ["F6"]}]}')
    _fake_model(monkeypatch, content, calls)
    body = client.post(f"{BASE}/advisor", json=ADVISOR).json()
    assert body["generated_by"] == "model" and body["recommended_trail"] == "green"
    assert body["model"] == get_settings().text_model_name
    shown = [point["text"] for point in body["points"]]
    by_id = {reason.id: reason.text for reason in reasons}
    fit = next(reason.text for reason in green if reason.kind == "fit")
    assert shown == [fit, *[by_id[i] for i in picked]]
    assert "$999,000" not in str(body)
    assert calls[0]["json"]["max_tokens"] == 300
    assert "headers" not in calls[0]  # no key configured in tests

    # The old reply shape, free text, or a pick against the preference: all the template.
    for bad in ('{"recommended_trail": "blue", "points": [{"text": "The blue trail is the '
                'standard pace.", "facts": ["F6"]}, {"text": "Compare it.", "facts": ["F3"]}]}',
                "I cannot help with that.",
                '{"recommended_trail": "black", "reasons": ["R1", "R2", "R3"]}'):
        _fake_model(monkeypatch, bad)
        fallback = client.post(f"{BASE}/advisor", json=ADVISOR).json()
        assert fallback["generated_by"] == "template" and fallback["model"] is None
        assert fallback["recommended_trail"] == "green"


def test_advisor_accepts_living_and_own_tuition(pathways_db: Path) -> None:
    body = client.post(f"{BASE}/advisor", json={
        **ADVISOR, "study": "my_school", "custom_tuition": 9000, "living": "home"}).json()
    assert body["generated_by"] == "template"
    facts = " ".join(fact["text"] for fact in body["facts"])
    assert "Your school, at the yearly tuition you entered" in facts
    assert "living costs not counted" in facts
    # "my_school" without the student's figure cannot be priced.
    assert client.post(f"{BASE}/advisor", json={**ADVISOR, "study": "my_school"}
                       ).status_code == 422


def test_read_text_needs_no_database() -> None:
    response = client.post(f"{BASE}/courses/read-text", json={
        "text": "BIOL 2401 Anatomy and Physiology I (4 credits)\nENGL 1301 Composition I 3 hrs"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["method"] == "pattern" and body["warnings"] == [] and body["dropped"] == 0
    assert set(body) == {"courses", "method", "warnings", "dropped"}
    assert body["courses"] == [
        {"id": "C1", "code": "BIOL 2401", "title": "Anatomy and Physiology I", "credits": 4.0,
         "details": None, "required": False},
        {"id": "C2", "code": "ENGL 1301", "title": "Composition I", "credits": 3.0,
         "details": None, "required": False}]
    empty = client.post(f"{BASE}/courses/read-text", json={"text": "nothing useful"}).json()
    assert empty["courses"] == [] and empty["warnings"]
    school = client.post(f"{BASE}/courses/read-text", json={
        "text": "Algebra 2\nChemistry\nEnglish 11"}).json()
    assert [course["title"] for course in school["courses"]] == ["Algebra 2", "Chemistry",
                                                                 "English 11"]
    assert all(course["code"] is None for course in school["courses"])
    long = "\n".join(f"TEST {1000 + i} Topic number {i} (3 credits)" for i in range(45))
    cut = client.post(f"{BASE}/courses/read-text", json={"text": long}).json()
    assert len(cut["courses"]) == 40 and cut["dropped"] == 5
    assert "5 were left out" in cut["warnings"][0]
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
    assert body["courses"][0]["credits"] is None  # "4" is not in the pasted text
    assert body["warnings"][0].startswith("A language model read this list.")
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
    assert body["warnings"][0].startswith("Check this list against your screen.")
    assert body["dropped"] == 0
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
                                "note": body["schedule"]["note"], "skipped": []}
    assert len(body["advisor_questions"]) == 5 and body["cautions"]
    # The nursing routes are hand-written, so the trail colour implies no credit pace.
    assert not any("credits a term" in caution for caution in body["cautions"])

    small = client.post(f"{BASE}/courses/advise", json={**ADVISE, "load_credits": 3}).json()
    assert small["schedule"]["ids"] == ["C2"]  # the required course; nothing else fits
    assert [entry["id"] for entry in small["schedule"]["skipped"]] == ["C1", "C3"]
    assert set(small["schedule"]["skipped"][0]) == {"id", "why"}
    assert "larger than your whole 3-credit target" in small["schedule"]["skipped"][0]["why"]


def test_course_advice_model_returns_ids_and_code_writes_the_reasons(pathways_db: Path,
                                                                      monkeypatch) -> None:
    calls: list = []
    _fake_model(monkeypatch, '{"picks": ['
                '{"id": "C1", "verdict": "priority", "builds": ["K1"], '
                '"reason": "Required for graduation at Johns Hopkins."}, '
                '{"id": "C3", "verdict": "optional", "builds": []}], '
                '"schedule": ["C3"], "advisor_questions": ["Demand a refund."], '
                '"cautions": ["You can safely ignore your school advisor."]}', calls)
    body = client.post(f"{BASE}/courses/advise", json=ADVISE).json()
    assert body["generated_by"] == "model"
    assert body["model"] == get_settings().text_model_name
    assert body["picks"][0]["reason"] == ("Builds Medicine and Dentistry, which O*NET lists for "
                                          "Registered Nurses.")
    assert body["schedule"]["ids"] == ["C2", "C1", "C3"]
    for text in ("Johns Hopkins", "Required for graduation", "refund", "safely ignore"):
        assert text not in str(body)
    assert len(body["advisor_questions"]) == 5
    sent = calls[0]["json"]["messages"][1]["content"]
    assert "K1 Medicine and Dentistry" in sent and "C1 | BIOL 2401 | Anatomy" in sent
    assert "Composition I" not in sent  # ticked as required, so never sent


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
