"""The model client: key header, image parts, per-call token limit and timeouts. No network."""

import base64
from types import SimpleNamespace

import httpx
import pytest

from app.services.text_model import CONNECT_TIMEOUT_SECONDS, TextModelUnavailable, chat_json


def settings(**changes) -> SimpleNamespace:
    fields = {"text_model_url": "http://model.test/", "text_model_name": "fake",
              "text_model_timeout_seconds": 30, "text_model_api_key": ""}
    fields.update(changes)
    return SimpleNamespace(**fields)


def capture(monkeypatch, content='{"ok": true}', status: int = 200) -> list[dict]:
    calls: list[dict] = []

    def post(url, **kwargs):
        calls.append({"url": url, **kwargs})
        request = httpx.Request("POST", url)
        return httpx.Response(status, request=request,
                              json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr("app.services.text_model.httpx.post", post)
    return calls


def test_plain_call_sends_no_header_and_keeps_the_old_shape(monkeypatch) -> None:
    calls = capture(monkeypatch, "<think>x</think>Sure: {\"ok\": true} done")
    assert chat_json(settings(), "system", "user") == {"ok": True}
    call = calls[0]
    assert call["url"] == "http://model.test/v1/chat/completions"
    assert set(call) == {"url", "json", "timeout"}  # no headers without a key
    assert call["json"]["max_tokens"] == 700
    assert call["json"]["messages"][1] == {"role": "user", "content": "user"}
    timeout = call["timeout"]
    assert timeout.connect == CONNECT_TIMEOUT_SECONDS == 5.0 and timeout.read == 30


def test_api_key_goes_in_the_authorization_header(monkeypatch) -> None:
    calls = capture(monkeypatch)
    chat_json(settings(text_model_api_key="  secret-key "), "s", "u", max_tokens=2000)
    assert calls[0]["headers"] == {"Authorization": "Bearer secret-key"}
    assert calls[0]["json"]["max_tokens"] == 2000
    assert "secret-key" not in str(calls[0]["json"])


def test_images_become_data_uri_parts(monkeypatch) -> None:
    calls = capture(monkeypatch)
    chat_json(settings(), "s", "read this", images=[("image/png", b"\x89PNG"),
                                                    ("image/jpeg", b"\xff\xd8")])
    content = calls[0]["json"]["messages"][1]["content"]
    assert content[0] == {"type": "text", "text": "read this"}
    assert content[1] == {"type": "image_url", "image_url": {
        "url": "data:image/png;base64," + base64.b64encode(b"\x89PNG").decode()}}
    assert content[2]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_short_read_timeout_also_caps_the_connect_timeout(monkeypatch) -> None:
    calls = capture(monkeypatch)
    chat_json(settings(text_model_timeout_seconds=2), "s", "u")
    assert calls[0]["timeout"].connect == 2 and calls[0]["timeout"].read == 2


def test_failures_raise_unavailable_without_leaking_the_key(monkeypatch) -> None:
    with pytest.raises(TextModelUnavailable, match="No text model"):
        chat_json(settings(text_model_url=""), "s", "u")

    capture(monkeypatch, status=401)
    with pytest.raises(TextModelUnavailable) as error:
        chat_json(settings(text_model_api_key="secret-key"), "s", "u")
    assert "401" in str(error.value) and "secret-key" not in str(error.value)

    for content in ("no json here", "{broken", "[1, 2]"):
        capture(monkeypatch, content)
        with pytest.raises(TextModelUnavailable):
            chat_json(settings(), "s", "u")

    def down(url, **kwargs):
        raise httpx.ConnectTimeout("timed out")

    monkeypatch.setattr("app.services.text_model.httpx.post", down)
    with pytest.raises(TextModelUnavailable, match="ConnectTimeout"):
        chat_json(settings(), "s", "u")


def test_a_per_call_timeout_shortens_the_read_timeout_and_never_lengthens_it(monkeypatch) -> None:
    calls = capture(monkeypatch)
    chat_json(settings(), "s", "u", timeout=4)
    assert calls[0]["timeout"].read == 4 and calls[0]["timeout"].connect == 4
    chat_json(settings(), "s", "u", timeout=120)
    assert calls[1]["timeout"].read == 30
    chat_json(settings(), "s", "u", timeout=0)
    assert calls[2]["timeout"].read == 0.5


def test_the_class_model_is_on_by_default(monkeypatch):
    from app.core.config import CLASS_MODEL_NAME, CLASS_MODEL_URL, Settings

    for name in ("TEXT_MODEL_URL", "TEXT_MODEL_NAME", "TEXT_MODEL_API_KEY", "TEXT_MODEL_ENABLED"):
        monkeypatch.delenv(name, raising=False)
    plain = Settings(_env_file=None)
    assert (plain.text_model_url, plain.text_model_name) == (CLASS_MODEL_URL, CLASS_MODEL_NAME)
    # Blank lines in .env, or the old default name, still mean the class model.
    blank = Settings(_env_file=None, text_model_url=" ", text_model_name="")
    assert (blank.text_model_url, blank.text_model_name) == (CLASS_MODEL_URL, CLASS_MODEL_NAME)
    old = Settings(_env_file=None, text_model_url="", text_model_name="Qwen3.6-35B-A3B")
    assert old.text_model_name == CLASS_MODEL_NAME
    # Another server keeps its own settings.
    other = Settings(_env_file=None, text_model_url="http://local:1", text_model_name="m")
    assert (other.text_model_url, other.text_model_name) == ("http://local:1", "m")
    # Only the test suite's switch leaves an empty URL off.
    off = Settings(_env_file=None, text_model_enabled=False, text_model_url="")
    assert off.text_model_url == ""
