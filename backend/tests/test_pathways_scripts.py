"""The data setup command, the model check helper and the contract export. No network."""

import importlib.util
import sqlite3
import sys
import zlib
from pathlib import Path

from app.pathways.courses import image_type
from tests.conftest import BLS_FIXTURE, ONET_FIXTURE

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


def load(name: str):
    sys.path.insert(0, str(SCRIPTS))
    try:
        spec = importlib.util.spec_from_file_location(f"cq_script_{name}", SCRIPTS / f"{name}.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(str(SCRIPTS))


def test_setup_data_builds_the_database_and_loads_bls(tmp_path, monkeypatch, capsys) -> None:
    setup_data = load("setup_data")
    target = tmp_path / "careers.db"
    monkeypatch.setattr(sys, "argv", ["setup_data.py", "--source", str(ONET_FIXTURE),
                                      "--target", str(target), "--bls", str(BLS_FIXTURE)])
    assert setup_data.main() == 0
    out = capsys.readouterr().out
    assert "BLS pay and outlook loaded for 3 occupations" in out
    with sqlite3.connect(target) as db:
        assert db.execute("SELECT COUNT(*) FROM occupation_outlook").fetchone() == (3,)


def test_setup_data_explains_missing_bls_and_failed_download(tmp_path, monkeypatch, capsys
                                                             ) -> None:
    setup_data = load("setup_data")
    target = tmp_path / "careers.db"
    monkeypatch.setattr(sys, "argv", ["setup_data.py", "--source", str(ONET_FIXTURE),
                                      "--target", str(target), "--bls",
                                      str(tmp_path / "missing.csv")])
    assert setup_data.main() == 0
    out = capsys.readouterr().out
    assert "BLS pay and outlook are missing" in out and "build_bls.py" in out
    assert "bls.gov/emp/tables.htm" in out and target.is_file()

    def refuse(url, target):
        raise OSError("no network")

    monkeypatch.setattr(setup_data, "download", refuse)
    monkeypatch.setattr(sys, "argv", ["setup_data.py", "--source", str(tmp_path / "onet.zip"),
                                      "--target", str(tmp_path / "other.db")])
    assert setup_data.main() == 1
    assert "onetcenter.org" in capsys.readouterr().out
    assert not (tmp_path / "other.db").exists()


def test_build_bls_guesses_which_download_is_which(tmp_path) -> None:
    build_bls = load("build_bls")
    (tmp_path / "occupation.xlsx").write_bytes(b"")
    (tmp_path / "national_M2024_dl.xlsx").write_bytes(b"")
    (tmp_path / "notes.txt").write_text("ignore me")
    projections, oews = build_bls.find_inputs(tmp_path)
    assert projections.name == "occupation.xlsx" and oews.name == "national_M2024_dl.xlsx"
    assert build_bls.find_inputs(tmp_path / "empty") == (None, None)


def test_check_models_png_is_a_valid_image_and_off_model_fails_cleanly(monkeypatch, capsys
                                                                       ) -> None:
    check_models = load("check_models")
    png = check_models.solid_png()
    assert image_type(png) == "image/png"
    # Walk the chunks and verify each CRC, as a decoder would.
    position, kinds = 8, []
    while position < len(png):
        length = int.from_bytes(png[position:position + 4], "big")
        kind = png[position + 4:position + 8]
        data = png[position + 8:position + 8 + length]
        crc = int.from_bytes(png[position + 8 + length:position + 12 + length], "big")
        assert zlib.crc32(kind + data) == crc
        kinds.append(kind)
        if kind == b"IDAT":
            assert len(zlib.decompress(data)) == 32 * (1 + 3 * 32)
        position += 12 + length
    assert kinds == [b"IHDR", b"IDAT", b"IEND"]

    # conftest turns the model off, which is the default install: not a failure.
    assert check_models.main() == 0
    printed = capsys.readouterr().out
    assert "model is off" in printed and "FAIL" not in printed

    monkeypatch.setenv("TEXT_MODEL_URL", "http://model.test")
    check_models.get_settings.cache_clear()
    monkeypatch.setattr(check_models, "chat_json", lambda *a, **k: (_ for _ in ()).throw(
        check_models.TextModelUnavailable("ConnectError: refused")))
    assert check_models.main() == 1  # switched on but unreachable is a failure
    assert capsys.readouterr().out.count("FAIL") == 2
    monkeypatch.setenv("TEXT_MODEL_URL", "")
    check_models.get_settings.cache_clear()

    def fake_chat(settings, system, user, max_tokens=700, images=None):
        return {"colour": "Red"} if images else {"ok": True}

    monkeypatch.setattr(check_models, "chat_json", fake_chat)
    assert check_models.check_text(None) == (True, "answered with JSON")
    assert check_models.check_image(None)[0] is True


def test_contract_export_covers_requests_and_responses() -> None:
    export = load("export_pathways_contract")
    text = export.contract()
    for name in ("DestinationsRequest", "DestinationsResponse", "DestinationCard", "TrailsRequest",
                 "TrailsResponse", "Trail", "Stage", "TrailCost", "AdvisorRequest",
                 "AdvisorResponse", "CourseList", "Course", "CourseAdviceRequest", "CourseAdvice",
                 "Pay", "Education", "SalaryCheck", "Money", "Years", "LifeStage", "DataSource"):
        assert f"export type {name} = " in text, name
    assert 'export type Rating = "green" | "blue" | "black";' in text
    assert "  id: Rating;" in text and "  study: StudyOption;" in text
    assert "  pay: Pay | null;" in text and "  field?: Field | null;" in text
    assert "  survey_scores?: { [key: string]: number } | null;" in text
    assert "  college_years_completed?: number | null;" in text
    # The v2 Part 1 additions (docs/pathways-v2.md, "Contract changes").
    assert ('export type StudyOption = "community_college_start" | "public_in_state" | '
            '"public_out_of_state" | "private_nonprofit" | "my_school";') in text
    assert 'export type Living = "campus" | "home";' in text
    assert ('  kind: "school" | "training" | "work" | "exam" | "licence" | "application";'
            in text)
    assert text.count("  living?: Living;") == 3            # /trails, /advisor and /chat
    assert text.count("  custom_tuition?: number | null;") == 3
    for line in ("  effort_rank: number;", "  years_to_full_pay: Years | null;",
                 "  living_counted: boolean;", "  over_limit: boolean;",
                 "  skipped: Array<SkippedCourse>;", "  dropped: number;"):
        assert line in text, line
    assert "export type SkippedCourse = {\n  id: string;\n  why: string;\n};" in text
    # The Part 2 additions and changes.
    for name in ("Milestone", "Major", "Ask", "About", "ChatRequest", "ChatResponse",
                 "ChatSentence", "ChatCheckin", "ChatCheckinPick", "ChatTurn"):
        assert f"export type {name} = " in text, name
    assert 'export type Grade = 9 | 10 | 11 | 12;' in text
    assert ('export type MilestoneKind = "class" | "exam" | "application" | "licence" | '
            '"experience" | "money" | "backup";') in text
    assert 'export type LoadUnit = "credits" | "classes";' in text
    assert ('export type ChatIntent = "this_term" | "worth_it" | "cost_difference" | '
            '"real_cost" | "major" | "backup";') in text
    assert text.count("  grade?: Grade | null;") == 3       # /trails, /advisor and /chat
    assert ("export type Milestone = {\n  id: string;\n  label: string;\n  timing: string;\n"
            "  kind: MilestoneKind;\n  detail: string | null;\n};") in text
    assert ("export type About = {\n  tasks: Array<string>;\n  majors: Array<Major>;\n"
            "  fallbacks: Array<DestinationCard>;\n  guidance_note: string;\n};") in text
    for line in ("  credits_total: number | null;", "  credits_per_term: number | null;",
                 "  milestones: Array<Milestone>;", "  about: About;", "  ask: Array<Ask>;",
                 "  load?: number | null;", "  load_unit?: LoadUnit | null;",
                 "  load_credits?: number | null;", "  trail_id?: Rating | null;",
                 "  checkins?: Array<ChatCheckin>;", "  history?: Array<ChatTurn>;",
                 "  intent?: ChatIntent | null;", "  question?: string | null;",
                 "  sentences: Array<ChatSentence>;", "  cannot_answer: boolean;",
                 '  generated_by: "model" | "plan";', '  role: "student" | "advisor";'):
        assert line in text, line
    assert text.count("  life_stage?: LifeStage | null;") == 2   # read-text and advise
    assert text.count("  ask: Array<Ask>;") == 2                 # course advice and chat
    assert "advisor_questions" not in text
    # Dropped from the plan's first draft, and never built.
    for dropped in ("progress", "signals", "intake"):
        assert dropped not in text, dropped
