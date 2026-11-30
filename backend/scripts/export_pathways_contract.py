"""Generate the frontend pathways contract from Pydantic. Run with --check in CI.

Requests are included as well as responses. In a request, a field with a default is
optional (``key?:``); in a response every key is present and optional values are ``| null``.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import get_args

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.schemas import pathways  # noqa: E402

REQUESTS = (
    pathways.DestinationsRequest, pathways.TrailsRequest, pathways.AdvisorRequest,
    pathways.ReadTextRequest, pathways.CourseAdviceRequest, pathways.ChatRequest,
)
RESPONSES = (
    pathways.DestinationsResponse, pathways.TrailsResponse, pathways.AdvisorResponse,
    pathways.CourseList, pathways.CourseAdvice, pathways.ChatResponse,
)
# Literal aliases are inlined by Pydantic; name them again so the file reads like the design.
ALIASES = {
    "EducationLevel": pathways.EducationLevel, "Rating": pathways.Rating,
    "StudyOption": pathways.StudyOption, "Living": pathways.Living, "Field": pathways.Field,
    "AdvisorPreference": pathways.Preference, "Verdict": pathways.Verdict,
    "Grade": pathways.Grade, "MilestoneKind": pathways.MilestoneKind,
    "LoadUnit": pathways.LoadUnit, "ChatIntent": pathways.ChatIntent,
}
ALIAS_BY_VALUES = {frozenset(get_args(alias)): name for name, alias in ALIASES.items()}
TARGET = Path(__file__).resolve().parents[2] / "frontend/src/features/pathways/contract.ts"


def ts_type(schema: dict, request: bool = False) -> str:
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[1]
    if "const" in schema:
        return json.dumps(schema["const"])
    if "enum" in schema:
        name = ALIAS_BY_VALUES.get(frozenset(schema["enum"]))
        return name or " | ".join(json.dumps(value) for value in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(ts_type(value, request) for value in schema["anyOf"])
    if "allOf" in schema and len(schema["allOf"]) == 1:
        return ts_type(schema["allOf"][0], request)
    kind = schema.get("type")
    if kind == "array":
        return f"Array<{ts_type(schema['items'], request)}>"
    if kind == "object" and "properties" in schema:
        required = set(schema.get("required", []))
        fields = []
        for key, value in schema["properties"].items():
            optional = "?" if request and key not in required else ""
            fields.append(f"  {key}{optional}: {ts_type(value, request)};")
        return "{\n" + "\n".join(fields) + "\n}"
    if kind == "object":
        values = schema.get("additionalProperties")
        inner = ts_type(values, request) if isinstance(values, dict) else "unknown"
        return f"{{ [key: string]: {inner} }}"
    if kind in ("string", "boolean", "null"):
        return kind
    if kind in ("integer", "number"):
        return "number"
    raise ValueError(f"Unsupported schema form: {schema}")


def contract() -> str:
    definitions: dict[str, tuple[dict, bool]] = {}
    # Requests use the validation schema (what the server accepts); responses the
    # serialization schema (what it sends). Shared nested models take the response form.
    for models, mode, request in ((REQUESTS, "validation", True),
                                  (RESPONSES, "serialization", False)):
        for model in models:
            schema = model.model_json_schema(mode=mode)
            for name, value in schema.pop("$defs", {}).items():
                definitions[name] = (value, request)
            definitions[model.__name__] = (schema, request)
    lines = ["// Generated from backend/app/schemas/pathways.py. Do not edit by hand.",
             "// Regenerate: python scripts/export_pathways_contract.py (from backend)."]
    for name, alias in ALIASES.items():
        values = " | ".join(json.dumps(value) for value in get_args(alias))
        lines.append(f"export type {name} = {values};\n")
    for name, (value, request) in sorted(definitions.items()):
        lines.append(f"export type {name} = {ts_type(value, request)};\n")
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--out", type=Path, default=TARGET,
                        help="write somewhere else, for example to diff against a hand-written "
                             "contract")
    args = parser.parse_args()
    expected = contract()
    if args.check:
        if not args.out.exists() or args.out.read_text(encoding="utf-8") != expected:
            raise SystemExit(
                "Pathways contract is stale. Run scripts/export_pathways_contract.py.")
        print("Pathways contract matches Pydantic.")
    else:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(expected, encoding="utf-8")
        print(f"Pathways contract generated: {args.out}")
