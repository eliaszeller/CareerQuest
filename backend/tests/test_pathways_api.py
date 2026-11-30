"""Route tests for /api/v1/pathways (TestClient). Service logic is tested in the other
test_pathways_* files, which do not need FastAPI."""

import sqlite3
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.pathways.advisor import build_reasons, collect_facts
from app.pathways.chat import CRISIS_SENTENCES, load_plan
from app.pathways.plan import trail_plan
from app.pathways.prompts import CHAT_CHECK_PROMPT, CHAT_PROMPT
from app.repositories.careers import CareerRepository
from app.schemas.pathways import AdvisorRequest, ChatRequest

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
        ("chat", {"soc": DS, "life_stage": "college", "study": "public_in_state",
                  "intent": "this_term"}),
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
    assert set(body) == {"occupation", "trails", "higher_runs", "assumptions", "sources",
                         "about"}
    assert body["occupation"]["soc"] == EL
    assert body["occupation"]["salary_check"]["status"] == "above_typical"
    assert [trail["id"] for trail in body["trails"]] == ["green", "blue"]
    blue = body["trails"][1]
    assert set(blue) == {"id", "rating", "name", "tagline", "generic", "stages", "years_to_start",
                         "years_to_full_pay", "effort_rank", "workload", "pros", "cons",
                         "best_for", "costs", "credits_total", "credits_per_term",
                         "milestones"}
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
    assert [(trail["credits_total"], trail["credits_per_term"]) for trail in generic["trails"]
            ] == [(120, 12), (120, 15), (120, 18)]
    # An apprenticeship is not paced by credits.
    assert blue["credits_total"] is None and blue["credits_per_term"] is None

    graduate = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "graduate_or_professional"}).json()
    assert len(graduate["trails"]) == 1 and graduate["trails"][0]["stages"]


def test_trails_milestones(pathways_db: Path) -> None:
    body = client.post(f"{BASE}/trails", json={
        "soc": RN, "life_stage": "high_school", "grade": 11}).json()
    green = body["trails"][0]
    steps = {step["id"]: step for step in green["milestones"]}
    assert set(green["milestones"][0]) == {"id", "label", "timing", "kind", "detail"}
    assert [step["id"] for step in green["milestones"]] == [
        "class:school-subjects", "class:college-credit", "experience:try-it",
        "application:program-list", "money:aid-forms", "application:first-applications",
        "backup:name-a-backup", "class:prerequisites", "application:apply-nursing-program",
        "money:compare-offers", "class:nursing-program", "exam:nclex", "licence:rn-licence"]
    for step in green["milestones"]:
        assert step["id"].startswith(step["kind"] + ":") and step["label"] and step["timing"]
        assert step["kind"] in ("class", "exam", "application", "licence", "experience",
                                "money", "backup")
    assert steps["experience:try-it"]["label"] == (
        "Try it first: shadow or volunteer in patient care")
    # Three questions, the first two built from the job's O*NET tasks.
    lines = steps["experience:try-it"]["detail"].split("\n")
    assert lines[1] == "Three questions to ask:" and len(lines) == 5
    assert "“Administer medications to patients" in lines[2] and lines[4].startswith("3. ")
    assert "CNA" in steps["class:college-credit"]["label"]
    assert steps["money:aid-forms"]["timing"] == "the fall of your senior year"
    assert steps["class:school-subjects"]["timing"] == "this year and your senior year"
    assert "Pick one related job" in steps["backup:name-a-backup"]["detail"]  # no fallbacks
    assert steps["exam:nclex"]["label"] == "NCLEX-RN licensing exam"

    # The grade changes timing only. Ids stay put, and so do they when study or living change.
    senior = client.post(f"{BASE}/trails", json={
        "soc": RN, "life_stage": "high_school", "grade": 12, "living": "home",
        "custom_tuition": 5000}).json()["trails"][0]["milestones"]
    assert [step["id"] for step in senior] == [step["id"] for step in green["milestones"]]
    assert senior[4]["timing"] == "this fall, as soon as the form opens"
    plain = client.post(f"{BASE}/trails", json={"soc": RN, "life_stage": "high_school"}).json()
    assert plain["trails"][0]["milestones"][0]["timing"] == "while you are in high school"
    # A grade sent for a college student is accepted and ignored.
    college = client.post(f"{BASE}/trails", json={
        "soc": DS, "life_stage": "college", "college_years_completed": 1, "grade": 12}).json()
    assert [step["id"] for step in college["trails"][1]["milestones"]] == [
        "class:bachelors", "experience:try-it", "application:recruiting",
        "experience:internship", "money:aid-forms", "backup:name-a-backup"]
    for bad in (8, 13, "11", 11.5):
        assert client.post(f"{BASE}/trails", json={
            "soc": RN, "life_stage": "high_school", "grade": bad}).status_code == 422, bad


def test_trails_about_this_job(pathways_db: Path) -> None:
    about = client.post(f"{BASE}/trails", json={"soc": DS, "life_stage": "college"}).json()[
        "about"]
    assert set(about) == {"tasks", "majors", "fallbacks", "guidance_note"}
    assert len(about["tasks"]) == 5
    assert about["tasks"][0] == ("Analyze, manipulate, or process large sets of data using "
                                 "statistical software.")
    assert about["majors"][0] == {
        "name": "Statistics, mathematics or data science", "note": "The most direct route."}
    assert about["guidance_note"] == ("General guidance written by the CareerQuest team, not an "
                                      "official source.")
    # Related occupations at the same or a lower entry level, closest first, as full cards.
    assert [card["soc"] for card in about["fallbacks"]] == [RN, EL]
    assert set(about["fallbacks"][0]) == {"soc", "title", "summary", "education", "pay",
                                          "outlook", "fit", "salary_check", "over_limit"}
    assert about["fallbacks"][0]["pay"]["median"] == 90000
    # The backup milestone names them.
    blue = client.post(f"{BASE}/trails", json={"soc": DS, "life_stage": "college"}).json()[
        "trails"][1]
    backup = next(step for step in blue["milestones"] if step["id"] == "backup:name-a-backup")
    assert "Registered Nurses and Electricians" in backup["detail"]
    trade = client.post(f"{BASE}/trails", json={"soc": EL, "life_stage": "workforce"}).json()[
        "about"]
    assert trade["fallbacks"] == [] and len(trade["tasks"]) == 3
    assert trade["majors"][0]["name"] == "No college major is needed"


def test_trails_about_without_task_data(career_db: Path) -> None:
    with sqlite3.connect(career_db) as db:
        db.execute("DROP TABLE tasks")  # a database built before the task files were read
    body = client.post(f"{BASE}/trails", json={"soc": RN, "life_stage": "college"}).json()
    assert body["about"]["tasks"] == [] and body["about"]["majors"][0]["name"] == "Nursing"
    try_it = next(step for step in body["trails"][0]["milestones"]
                  if step["id"] == "experience:try-it")
    assert "What does a typical week really look like?" in try_it["detail"]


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
    # The grade is accepted (it only matters to milestones) and a bad one is refused.
    assert client.post(f"{BASE}/advisor", json={
        **ADVISOR, "life_stage": "high_school", "college_years_completed": None,
        "grade": 10}).status_code == 200
    assert client.post(f"{BASE}/advisor", json={**ADVISOR, "grade": 7}).status_code == 422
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


def test_read_text_takes_the_life_stage() -> None:
    timetable = {"text": "Algebra 2\nChemistry\nEnglish 11"}
    plain = client.post(f"{BASE}/courses/read-text", json=timetable).json()
    assert len(plain["warnings"]) == 2  # no course codes, no credit hours
    school = client.post(f"{BASE}/courses/read-text", json={
        **timetable, "life_stage": "high_school"}).json()
    assert [course["title"] for course in school["courses"]] == ["Algebra 2", "Chemistry",
                                                                 "English 11"]
    assert school["warnings"] == [] and school["method"] == "pattern"
    college = client.post(f"{BASE}/courses/read-text", json={
        **timetable, "life_stage": "college"}).json()
    assert college == plain
    assert client.post(f"{BASE}/courses/read-text", json={
        **timetable, "life_stage": None}).json() == plain
    assert client.post(f"{BASE}/courses/read-text", json={
        **timetable, "life_stage": "retired"}).status_code == 422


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
    assert set(body) == {"picks", "schedule", "ask", "cautions", "generated_by", "model"}
    assert body["generated_by"] == "template" and body["model"] is None
    assert [pick["id"] for pick in body["picks"]] == ["C1", "C2", "C3"]
    assert [pick["verdict"] for pick in body["picks"]] == ["priority", "required", "optional"]
    assert set(body["picks"][0]) == {"id", "verdict", "reason", "builds"}
    assert body["picks"][0]["builds"] == ["Medicine and Dentistry"]
    assert body["schedule"] == {"ids": ["C2", "C1", "C3"], "credits": 10.0,
                                "note": body["schedule"]["note"], "skipped": []}
    assert len(body["ask"]) == 5 and body["cautions"]
    assert body["ask"][0] == {
        "who": "Your academic advisor",
        "question": "Which of these courses count toward my program, and which would be "
                    "electives?"}
    assert [entry["who"] for entry in body["ask"]] == ["Your academic advisor"] * 4 + [
        "The transfer office"]
    assert "advisor_questions" not in body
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
    assert len(body["ask"]) == 5 and "advisor_questions" not in body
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


NEW_ADVISE = {key: value for key, value in ADVISE.items() if key != "load_credits"}
TIMETABLE = [{"id": f"C{number}", "title": title} for number, title in enumerate(
    ("Anatomy and Physiology", "Chemistry", "English 11", "Algebra 2", "Ceramics"), 1)]


def test_course_advice_load_and_unit_replace_load_credits(pathways_db: Path) -> None:
    old = client.post(f"{BASE}/courses/advise", json=ADVISE).json()
    new = client.post(f"{BASE}/courses/advise", json={**NEW_ADVISE, "load": 12}).json()
    explicit = client.post(f"{BASE}/courses/advise", json={
        **NEW_ADVISE, "load": 12, "load_unit": "credits", "life_stage": "college"}).json()
    assert old == new == explicit
    # A load below full time adds the question for the aid office.
    light = client.post(f"{BASE}/courses/advise", json={**NEW_ADVISE, "load": 9}).json()
    assert light["ask"][-1] == {
        "who": "The financial aid office",
        "question": "Would taking a lighter load this term change my financial aid?"}
    for bad in ({}, {"load": 0}, {"load": 25}, {"load": 13, "load_unit": "classes"},
                {"load": 12, "load_unit": "hours"}, {"load_credits": 2},
                {"load": 12, "life_stage": "retired"}):
        assert client.post(f"{BASE}/courses/advise", json={**NEW_ADVISE, **bad}
                           ).status_code == 422, bad


def test_course_advice_by_life_stage(pathways_db: Path) -> None:
    school = client.post(f"{BASE}/courses/advise", json={
        "soc": RN, "term": "Fall 2026", "courses": TIMETABLE, "load": 4,
        "life_stage": "high_school"}).json()
    assert school["schedule"]["credits"] is None and len(school["schedule"]["ids"]) == 4
    assert school["schedule"]["ids"][0] == "C1"
    assert school["schedule"]["skipped"] == [
        {"id": "C5", "why": "Your 4-class target was already full."}]
    assert "4-class target" in school["schedule"]["note"]
    assert {entry["who"] for entry in school["ask"]} == {"Your school counsellor"}
    assert school["ask"][2]["question"] == ("Is 4 classes a sensible load for me this term, "
                                            "given my other commitments?")
    assert school["cautions"][0].startswith("We cannot see what your school requires.")

    graduate = client.post(f"{BASE}/courses/advise", json={
        **NEW_ADVISE, "load": 12, "life_stage": "graduate_or_professional"}).json()
    assert graduate["ask"][0] == {
        "who": "The program's admissions office",
        "question": "Which of my past courses count as your prerequisites, and what am I "
                    "missing?"}
    assert "its prerequisite list comes first" in graduate["cautions"][0]
    assert graduate["schedule"]["ids"] == ["C2", "C1", "C3"]

    working = client.post(f"{BASE}/courses/advise", json={
        **NEW_ADVISE, "life_stage": "workforce"})
    assert working.status_code == 200  # no load needed: there is no schedule to fill
    body = working.json()
    assert body["schedule"] == {
        "ids": [], "credits": None, "skipped": [],
        "note": body["schedule"]["note"]}
    assert body["schedule"]["note"].startswith("No term schedule: you told us you are working")
    assert len(body["picks"]) == 3
    assert body["ask"][-1]["who"] == "Your state licensing board"
    # Every other life stage needs a load.
    assert client.post(f"{BASE}/courses/advise", json={
        **NEW_ADVISE, "life_stage": "college"}).status_code == 422


# --- POST /chat ---------------------------------------------------------------------------

CHAT = {"soc": DS, "life_stage": "college", "college_years_completed": 1,
        "study": "public_in_state", "living": "campus", "trail_id": "blue",
        "checkins": [{"term": "Fall 2026", "picks": [
            {"title": "STAT 2010 Statistics", "verdict": "priority"},
            {"title": "Yoga", "verdict": "optional"}]}],
        "history": [{"role": "student", "text": "hello"},
                    {"role": "advisor", "text": "Hello. Ask me about your plan."}]}
ALL_CLEAR = '{"school": false, "requirement": false, "promise": false, "number": false, ' \
            '"skip": false}'


def _fake_chat_model(monkeypatch, reply: str, verdict: str = ALL_CLEAR,
                     calls: list | None = None) -> None:
    """A model server that answers the chat prompt with ``reply`` and the checker's prompt
    with ``verdict``."""
    monkeypatch.setenv("TEXT_MODEL_URL", "http://model.test")
    get_settings.cache_clear()

    def post(url, **kwargs):
        if calls is not None:
            calls.append(kwargs)
        system = kwargs["json"]["messages"][0]["content"]
        content = verdict if system == CHAT_CHECK_PROMPT else reply
        request = httpx.Request("POST", url)
        return httpx.Response(200, request=request,
                              json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr("app.services.text_model.httpx.post", post)


def test_chat_answers_every_intent_from_the_plan(pathways_db: Path) -> None:
    for intent in ("this_term", "worth_it", "cost_difference", "real_cost", "major", "backup"):
        response = client.post(f"{BASE}/chat", json={**CHAT, "intent": intent})
        assert response.status_code == 200, intent
        assert response.headers["cache-control"] == "no-store"
        body = response.json()
        assert set(body) == {"sentences", "ask", "cannot_answer", "facts", "generated_by",
                             "model"}
        assert body["generated_by"] == "plan" and body["model"] is None
        assert body["cannot_answer"] is False and body["sentences"] and body["ask"]
        assert set(body["sentences"][0]) == {"text", "facts"}
        assert set(body["ask"][0]) == {"who", "question"}
        assert set(body["facts"][0]) == {"id", "text"}
        ids = {fact["id"] for fact in body["facts"]}
        for sentence in body["sentences"]:
            assert sentence["text"] and set(sentence["facts"]) <= ids
            for nonsense in ("$0 ", "0 years", "None", "{"):
                assert nonsense not in sentence["text"], (intent, sentence["text"])

    term = client.post(f"{BASE}/chat", json={**CHAT, "intent": "this_term"}).json()
    lines = [sentence["text"] for sentence in term["sentences"]]
    assert lines[0] == "First, check what you still need on your degree plan (this term)."
    assert "“STAT 2010 Statistics”" in lines[3] and "Fall 2026" in lines[3]
    assert term["ask"][0]["who"] == "Your academic advisor"

    worth = client.post(f"{BASE}/chat", json={**CHAT, "intent": "worth_it"}).json()
    lines = [sentence["text"] for sentence in worth["sentences"]]
    assert lines[0] == ("On the blue trail (About 3 more years, full-time), tuition comes to "
                        "$35,850 and living costs to $41,700, priced as: In-state public "
                        "university.")
    assert lines[1] == "Median pay for Data Scientists is $110,000 a year (BLS, national)."
    assert lines[2] == ("Tuition and living costs together come to $77,550, which is less than "
                        "one year of median pay.")
    assert "It does not show what you would pay after financial aid" in lines[4]
    assert [entry["who"] for entry in worth["ask"]] == ["The financial aid office",
                                                         "The career centre"]

    gap = client.post(f"{BASE}/chat", json={**CHAT, "intent": "cost_difference"}).json()
    assert "Tuition is the same on the blue and green trails: $35,850." in [
        sentence["text"] for sentence in gap["sentences"]]
    real = client.post(f"{BASE}/chat", json={**CHAT, "intent": "real_cost"}).json()
    assert "the net price: the sticker price minus grants and scholarships" in " ".join(
        sentence["text"] for sentence in real["sentences"])
    major = client.post(f"{BASE}/chat", json={**CHAT, "intent": "major"}).json()
    assert major["sentences"][1]["text"] == ("Statistics, mathematics or data science. The most "
                                             "direct route.")
    backup = client.post(f"{BASE}/chat", json={**CHAT, "intent": "backup"}).json()
    assert "Registered Nurses" in backup["sentences"][0]["text"]
    assert "Electricians" in backup["sentences"][0]["text"]


def test_chat_free_text_with_the_model_off_gets_the_nearest_intent(pathways_db: Path) -> None:
    button = client.post(f"{BASE}/chat", json={**CHAT, "intent": "worth_it"}).json()
    typed = client.post(f"{BASE}/chat", json={**CHAT, "question": "Is it worth it?"}).json()
    assert typed["generated_by"] == "plan" and typed["model"] is None
    assert typed["sentences"] == button["sentences"] and typed["ask"] == button["ask"]
    pay = client.post(f"{BASE}/chat", json={**CHAT, "question": "What is starting pay?"}).json()
    assert pay["sentences"][0]["text"].startswith("We do not have starting pay for Data")
    assert pay["ask"][0]["who"] == "The career centre"
    lost = client.post(f"{BASE}/chat", json={**CHAT, "question": "tell me a joke"}).json()
    assert lost["cannot_answer"] is True and lost["generated_by"] == "plan"
    other = client.post(f"{BASE}/chat", json={
        **CHAT, "question": "Should I be an electrician instead?"}).json()
    assert other["sentences"][1]["text"].startswith("Electricians: typical entry education")
    assert any(fact["text"].startswith("Other job named in the question: Electricians")
               for fact in other["facts"])


def test_chat_refusals_name_the_office_and_do_not_call_the_model(pathways_db: Path,
                                                                 monkeypatch) -> None:
    calls: list = []
    _fake_chat_model(monkeypatch, '{"sentences": [{"text": "Sure.", "facts": []}]}', calls=calls)
    for question, who in (
        ("What GPA or score do I need?", "The program's admissions office"),
        ("which school should I pick", "Your academic advisor"),
        ("how much financial aid will I get", "The financial aid office"),
        ("I am on an F-1 visa, can I work?", "The international student office"),
        ("can you write my essay", "Your academic advisor"),
        ("Do my credits count?", "The transfer office"),
    ):
        body = client.post(f"{BASE}/chat", json={**CHAT, "question": question}).json()
        assert body["cannot_answer"] is True and body["generated_by"] == "plan", question
        assert body["ask"][0]["who"] == who, question
        assert body["sentences"][0]["text"].startswith(("We cannot", "We do not")), question
    assert calls == []


def test_chat_crisis_reply_comes_before_the_database_and_the_model(monkeypatch) -> None:
    calls: list = []
    _fake_chat_model(monkeypatch, "{}", calls=calls)
    # No career database is built in this test: the reply does not need one.
    response = client.post(f"{BASE}/chat", json={
        **CHAT, "question": "I failed again and I want to kill myself"})
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    body = response.json()
    assert [sentence["text"] for sentence in body["sentences"]] == list(CRISIS_SENTENCES)
    assert "call or text 988" in body["sentences"][2]["text"]
    assert "school counsellor" in body["sentences"][1]["text"]
    assert body["facts"] == [] and body["ask"] == [] and body["generated_by"] == "plan"
    assert body["cannot_answer"] is True and body["model"] is None
    assert calls == []
    # The same request without those words needs the database, which is not there.
    assert client.post(f"{BASE}/chat", json={**CHAT, "question": "Is it worth it?"}
                       ).status_code == 503


def test_chat_model_answer_passes_the_validator_and_the_checker(pathways_db: Path,
                                                                monkeypatch) -> None:
    plan = load_plan(CareerRepository(pathways_db), ChatRequest(**CHAT, question="Is the pay "
                                                                                 "good?"))
    pay = plan.ids("pay")[0]
    reply = ('{"sentences": [{"text": "Median pay for Data Scientists is $110,000 a year ['
             + pay + '].", "facts": []}, {"text": "What you would pay depends on your aid.", '
             '"facts": []}], "ask": [{"who": "financial aid", "question": "What is my net '
             'price"}], "cannot_answer": false}')
    calls: list = []
    _fake_chat_model(monkeypatch, reply, calls=calls)
    body = client.post(f"{BASE}/chat", json={**CHAT, "question": "Is the pay good?"}).json()
    assert body["generated_by"] == "model" and body["model"] == get_settings().text_model_name
    assert body["sentences"] == [
        {"text": "Median pay for Data Scientists is $110,000 a year.", "facts": [pay]},
        {"text": "What you would pay depends on your aid.", "facts": []}]
    assert body["ask"] == [{"who": "The financial aid office",
                            "question": "What is my net price?"}]
    assert [fact["id"] for fact in body["facts"]] == [fact.id for fact in plan.facts]
    # Two calls: the answer, then the checker.
    assert len(calls) == 2
    assert calls[0]["json"]["messages"][0]["content"] == CHAT_PROMPT
    assert calls[1]["json"]["messages"][0]["content"] == CHAT_CHECK_PROMPT
    assert calls[0]["json"]["max_tokens"] == 500 and calls[1]["json"]["max_tokens"] == 80
    sent = calls[0]["json"]["messages"][1]["content"]
    assert "<question>Is the pay good?</question>" in sent and "student: hello" in sent
    assert f"{pay}. Yearly pay for Data Scientists" in sent
    assert calls[0]["timeout"].read <= 14

    # A button never goes to the model, even when one is connected.
    calls.clear()
    button = client.post(f"{BASE}/chat", json={**CHAT, "intent": "major"}).json()
    assert button["generated_by"] == "plan" and calls == []


def test_chat_refused_model_replies_fall_back_to_the_plan(pathways_db: Path, monkeypatch) -> None:
    expected = client.post(f"{BASE}/chat", json={**CHAT, "intent": "worth_it"}).json()
    good = ('{"sentences": [{"text": "Median pay for Data Scientists is $110,000 a year.", '
            '"facts": ["F3"]}], "ask": [], "cannot_answer": false}')
    cases = (
        # The validator refuses these, so the checker is never asked.
        ('{"sentences": [{"text": "You will definitely get a job at Google paying $250,000.", '
         '"facts": ["F3"]}]}', ALL_CLEAR, 1),
        ('{"sentences": [{"text": "Apply to Stanford University.", "facts": []}]}', ALL_CLEAR, 1),
        ("I cannot help with that.", ALL_CLEAR, 1),
        ('{"answer": "blue"}', ALL_CLEAR, 1),
        # The validator passes these; the checker says yes, or cannot be read.
        (good, ALL_CLEAR.replace('"promise": false', '"promise": true'), 2),
        (good, "not json", 2),
        (good, '{"school": false}', 2),
    )
    for reply, verdict, expected_calls in cases:
        calls: list = []
        _fake_chat_model(monkeypatch, reply, verdict, calls)
        body = client.post(f"{BASE}/chat", json={**CHAT, "question": "Is it worth it?"}).json()
        assert body["generated_by"] == "plan" and body["model"] is None, reply
        assert body["sentences"] == expected["sentences"], reply
        assert len(calls) == expected_calls, reply
        for word in ("Google", "Stanford", "250,000", "definitely"):
            assert word not in str(body), reply

    def down(*args, **kwargs):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr("app.services.text_model.httpx.post", down)
    body = client.post(f"{BASE}/chat", json={**CHAT, "question": "Is it worth it?"}).json()
    assert body["generated_by"] == "plan" and body["sentences"] == expected["sentences"]


def test_chat_errors(pathways_db: Path) -> None:
    ask = {**CHAT, "intent": "major"}
    assert client.post(f"{BASE}/chat", json={**ask, "soc": "11-1111.00"}).status_code == 404
    assert client.post(f"{BASE}/chat", json=CHAT).status_code == 422          # neither
    assert client.post(f"{BASE}/chat", json={**ask, "question": "and this"}).status_code == 422
    for bad in ({"intent": "weather"}, {"soc": "bad"}, {"life_stage": "retired"},
                {"study": "abroad"}, {"study": "my_school"}, {"trail_id": "red"},
                {"grade": 13}, {"living": "abroad"}, {"unknown": 1},
                {"history": [{"role": "robot", "text": "hi"}]},
                {"checkins": [{"term": "Fall", "picks": [{"title": "x", "verdict": "best"}]}]}):
        assert client.post(f"{BASE}/chat", json={**ask, **bad}).status_code == 422, bad
    for bad in ("", "   ", "x" * 501):
        assert client.post(f"{BASE}/chat", json={**CHAT, "question": bad}).status_code == 422
    # Optional fields may be left out or sent as null; a saved trail that is gone is handled.
    minimal = {"soc": RN, "life_stage": "high_school", "study": "community_college_start",
               "intent": "this_term"}
    assert client.post(f"{BASE}/chat", json=minimal).status_code == 200
    nulls = {**minimal, "college_years_completed": None, "grade": None, "target_salary": None,
             "custom_tuition": None, "trail_id": None, "question": None}
    assert client.post(f"{BASE}/chat", json=nulls).status_code == 200
    gone = client.post(f"{BASE}/chat", json={**minimal, "trail_id": "black", "grade": 11,
                                             "intent": "backup"}).json()
    assert gone["sentences"][0]["text"].startswith("The black trail you saved is not offered")
    own = client.post(f"{BASE}/chat", json={**ask, "study": "my_school", "custom_tuition": 9000,
                                            "intent": "real_cost"}).json()
    assert "Your school, at the yearly tuition you entered" in " ".join(
        sentence["text"] for sentence in own["sentences"])
