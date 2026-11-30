"""Generate the frontend survey contract and catalog from the backend. Run with --check in CI."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from export_character_contract import ts_type  # noqa: E402

from app.schemas.survey import SurveyResult  # noqa: E402

root = Path(__file__).resolve().parents[2]
schema = SurveyResult.model_json_schema(mode="serialization")
defs = schema.pop("$defs", {})
defs["SurveyResult"] = schema
files = {
    root / "frontend/src/features/survey/contract.ts": "// Generated from Pydantic. Do not edit.\n"
    + "\n".join(f"export type {k} = {ts_type(v)};\n" for k, v in defs.items()),
    root / "frontend/src/features/survey/catalog.json": (
        root / "backend/app/data/survey.v1.json"
    ).read_text(encoding="utf-8"),
}
for path, content in files.items():
    if "--check" in sys.argv:
        if not path.exists() or path.read_text(encoding="utf-8") != content:
            raise SystemExit(f"Stale survey contract: {path.name}")
    else:
        path.write_text(content, encoding="utf-8")
print("Survey contract and catalog match the backend." if "--check" in sys.argv
      else "Survey contract and catalog generated.")
