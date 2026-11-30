from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

pytest.importorskip("sklearn")

from app.careers.postings import build_postings  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.career_explain import Candidate, validate_choice  # noqa: E402

FIXTURE = Path(__file__).parent / "fixtures" / "linkedin_mini"
client = TestClient(app)
REQUEST = {"soc": "15-2051.00", "skills": ["Python", "Mathematics"], "goal": "Switch careers"}


@pytest.fixture
def market_db(career_db: Path) -> Path:
    build_postings(FIXTURE, career_db, None)
    return career_db


def _fake_model(monkeypatch, content: str, calls: list | None = None) -> None:
    monkeypatch.setenv("TEXT_MODEL_URL", "http://model.test")
    get_settings.cache_clear()

    def post(url, json, timeout):  # noqa: A002 - mirrors httpx.post
        if calls is not None:
            calls.append(json)
        request = httpx.Request("POST", url)
        return httpx.Response(200, request=request,
                              json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr("app.services.text_model.httpx.post", post)


def test_template_explanation_cites_real_facts(market_db) -> None:
    body = client.post("/api/v1/careers/explain", json=REQUEST).json()
    assert body["generated_by"] == "template"
    fact_ids = {fact["id"] for fact in body["facts"]}
    assert len(body["points"]) >= 2
    assert all(set(point["facts"]) <= fact_ids for point in body["points"])
    texts = " ".join(fact["text"] for fact in body["facts"])
    assert "Middle half of posted salaries" in texts
    assert "Skills you already show: " in texts and "Python" in texts
    assert len(body["sources"]) == 2


def test_model_picks_points_by_id_and_none_of_its_text_is_shown(market_db, monkeypatch) -> None:
    template = client.post("/api/v1/careers/explain", json=REQUEST).json()
    assert len(template["points"]) >= 2
    calls: list = []
    # The model's whole useful reply is ids. Everything else in it is ignored.
    _fake_model(monkeypatch, "<think>hmm</think>```json\n{\"summary\": \"You will get rich at "
                "Google.\", \"points\": [\"P2\", \"P1\", \"P99\", \"P2\", {\"text\": \"Most roles "
                "pay $999K.\", \"facts\": [\"F5\"]}]}\n```", calls)
    body = client.post("/api/v1/careers/explain", json=REQUEST).json()
    assert body["generated_by"] == "model"
    assert body["summary"] == template["summary"]
    # In the model's order, each shown once, with the server's own sentences and citations.
    assert body["points"] == [template["points"][1], template["points"][0]]
    assert "Google" not in str(body) and "$999K" not in str(body)
    prompt = calls[0]["messages"][1]["content"]
    assert "<goal>Switch careers</goal>" in prompt and "F1." in prompt and "P1 | " in prompt
    assert calls[0]["max_tokens"] == 120


def test_unreachable_or_ungrounded_model_falls_back(market_db, monkeypatch) -> None:
    _fake_model(monkeypatch, "Sorry, I can't help with that.")
    assert client.post("/api/v1/careers/explain", json=REQUEST).json()["generated_by"] == "template"

    monkeypatch.setenv("TEXT_MODEL_URL", "http://model.test")
    get_settings.cache_clear()

    def down(*args, **kwargs):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr("app.services.text_model.httpx.post", down)
    assert client.post("/api/v1/careers/explain", json=REQUEST).json()["generated_by"] == "template"


def test_validate_choice_reads_ids_only() -> None:
    candidates = [Candidate(id="P1", text="One.", facts=("F1",)),
                  Candidate(id="P2", text="Two.", facts=("F2",)),
                  Candidate(id="P3", text="Three.", facts=("F3",))]
    assert validate_choice({"points": ["P3", "P1"]}, candidates) == [candidates[2], candidates[0]]
    assert validate_choice({"points": ["P1", "P1", "P9", 4, None]}, candidates) is None
    assert validate_choice({"points": "P1, P2"}, candidates) is None
    # The old reply shape (free text with citations) is no longer accepted.
    assert validate_choice({"summary": "x", "points": [
        {"text": "About 1,234 postings matched.", "facts": ["F1"]},
        {"text": "Pay runs $110K to $155K.", "facts": ["F2"]}]}, candidates) is None


def test_explain_unknown_occupation_and_missing_data(career_db) -> None:
    assert client.post("/api/v1/careers/explain", json={"soc": "99-9999.00"}).status_code == 404
