"""Minimal client for an OpenAI-compatible chat model (Qwen locally or on the class server).

The same call handles text and, when ``images`` are given, vision. Nothing sent or received
is logged or written to disk.
"""

from __future__ import annotations

import base64
import json
import re
from collections.abc import Sequence

import httpx

from app.core.config import Settings

# Fail fast when the server is down or the address is wrong, so the template fallback shows
# quickly; a slow answer from a server that did connect gets the longer read timeout.
CONNECT_TIMEOUT_SECONDS = 5.0


class TextModelUnavailable(RuntimeError):
    """The text model is not configured, not reachable, or returned something unusable."""


def _strip_thinking(text: str) -> str:
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()


def _user_content(user: str, images: Sequence[tuple[str, bytes]] | None) -> str | list[dict]:
    """Plain text, or OpenAI-style parts with each image as a base64 data URI."""
    if not images:
        return user
    parts: list[dict] = [{"type": "text", "text": user}]
    for mime, data in images:
        encoded = base64.b64encode(data).decode("ascii")
        parts.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}})
    return parts


def chat_json(settings: Settings, system: str, user: str, max_tokens: int = 700,
              images: Sequence[tuple[str, bytes]] | None = None,
              timeout: float | None = None) -> dict:
    """Ask the model for one JSON object. Raises TextModelUnavailable on any failure.

    ``images`` is a list of (mime type, bytes) sent with the user message. The API key, when
    set, goes in the Authorization header and nowhere else. ``timeout`` shortens the read
    timeout for this call (the chat makes two calls and must stay inside the browser's wait);
    it never lengthens the configured one.
    """
    if not settings.text_model_url:
        raise TextModelUnavailable("No text model is configured.")
    payload = {
        "model": settings.text_model_name,
        "messages": [{"role": "system", "content": system},
                     {"role": "user", "content": _user_content(user, images)}],
        "temperature": 0.2,
        "max_tokens": max_tokens,
        # Qwen3 templates honour this; other servers ignore unknown fields.
        "chat_template_kwargs": {"enable_thinking": False},
    }
    url = settings.text_model_url.rstrip("/") + "/v1/chat/completions"
    read_timeout = float(settings.text_model_timeout_seconds)
    if timeout is not None:
        read_timeout = max(0.5, min(read_timeout, float(timeout)))
    options: dict = {
        "timeout": httpx.Timeout(read_timeout, connect=min(CONNECT_TIMEOUT_SECONDS, read_timeout))
    }
    api_key = (getattr(settings, "text_model_api_key", "") or "").strip()
    if api_key:
        options["headers"] = {"Authorization": f"Bearer {api_key}"}
    try:
        response = httpx.post(url, json=payload, **options)
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"] or ""
    except (httpx.HTTPError, httpx.InvalidURL, KeyError, IndexError, TypeError, ValueError,
            RecursionError) as exc:
        # Keep the reason short and free of request contents (and of the key).
        raise TextModelUnavailable(f"{type(exc).__name__}: {str(exc)[:200]}") from exc
    if not isinstance(content, str):
        raise TextModelUnavailable("The model did not return text.")
    text = _strip_thinking(content)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise TextModelUnavailable("The model did not return JSON.")
    try:
        data = json.loads(text[start:end + 1])
    except (json.JSONDecodeError, RecursionError) as exc:
        raise TextModelUnavailable("The model returned invalid JSON.") from exc
    if not isinstance(data, dict):
        raise TextModelUnavailable("The model returned JSON that is not an object.")
    return data
