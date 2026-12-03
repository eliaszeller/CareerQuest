"""Check the model connection: one text call and one image call. Prints PASS or FAIL.

Run from backend after setting TEXT_MODEL_URL, TEXT_MODEL_NAME and (if the server needs one)
TEXT_MODEL_API_KEY in .env:  python scripts/check_models.py
The image is a small picture generated here; nothing personal is sent.

The model is on by default (the class server). It is off only when the test suite's switch
leaves TEXT_MODEL_URL empty; the script then says "model is off" and exits 0.
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.services.text_model import TextModelUnavailable, chat_json  # noqa: E402

SYSTEM = "Reply with one JSON object and nothing else."


def solid_png(width: int = 32, height: int = 32, rgb: tuple[int, int, int] = (220, 30, 30)
              ) -> bytes:
    """A solid-colour PNG built with the standard library only."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    row = b"\x00" + bytes(rgb) * width
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(row * height))
            + chunk(b"IEND", b""))


def check_text(settings) -> tuple[bool, str]:
    try:
        data = chat_json(settings, SYSTEM, 'Return exactly {"ok": true}.', max_tokens=50)
    except TextModelUnavailable as exc:
        return False, str(exc)
    return (True, "answered with JSON") if data.get("ok") is True else (
        False, f"unexpected answer: {str(data)[:120]}")


def check_image(settings) -> tuple[bool, str]:
    try:
        data = chat_json(
            settings, SYSTEM,
            'The image is one solid colour. Return {"colour": "<its name in English>"}.',
            max_tokens=50, images=[("image/png", solid_png())])
    except TextModelUnavailable as exc:
        return False, str(exc)
    colour = str(data.get("colour", "")).casefold()
    if "red" in colour:
        return True, "saw the red test image"
    return False, (f"the model answered {colour or data!r:.80} for a red image; it may not "
                   "accept images")


def main() -> int:
    settings = get_settings()
    if not settings.text_model_url:
        print("OFF   The model is off: TEXT_MODEL_URL is empty. Nothing to check. The app "
              "uses its built-in templates, and screenshot reading asks for pasted text. To "
              "use a model, set TEXT_MODEL_URL and TEXT_MODEL_NAME in .env and run this again.")
        return 0
    key = "set" if settings.text_model_api_key else "not set"
    print(f"Server: {settings.text_model_url}   model: {settings.text_model_name}   "
          f"API key: {key}")
    failed = 0
    for name, check in (("text", check_text), ("image", check_image)):
        ok, reason = check(settings)
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {reason}")
        failed += not ok
    if failed:
        print("Hints: 401 or 403 means the key is missing or wrong; ConnectError or "
              "ConnectTimeout means the address is wrong or the server is down; 404 usually "
              "means the model name is wrong. The app keeps working on templates meanwhile.")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
