"""O*NET task statements: the optional ``tasks`` table and what the repository returns.

The loader must never fail the build: a missing file, a renamed column or a broken row gives
an empty (or shorter) table and a warning. No FastAPI here.
"""

import logging
import shutil
import sqlite3
from pathlib import Path

from app.careers.build import build_career_db
from app.careers.tasks import one_sentence
from app.repositories.careers import CareerRepository
from tests.conftest import ONET_FIXTURE

DS, RN, EL = "15-2051.00", "29-1141.00", "47-2111.00"


def build(tmp_path: Path, source: Path = ONET_FIXTURE) -> tuple[CareerRepository, dict]:
    target = tmp_path / "careers.db"
    counts = build_career_db(source, target)
    return CareerRepository(target), counts


def copy_fixture(tmp_path: Path) -> Path:
    source = tmp_path / "onet"
    shutil.copytree(ONET_FIXTURE, source)
    return source


def test_tasks_are_ranked_by_importance_and_trimmed_to_one_sentence(tmp_path) -> None:
    repo, counts = build(tmp_path)
    assert counts["tasks"] == 13  # the row for an occupation that is not in the build is skipped
    tasks = repo.tasks(DS)
    assert len(tasks) == 5
    assert tasks[0] == ("Analyze, manipulate, or process large sets of data using statistical "
                        "software.")
    assert tasks[1].startswith("Identify business problems")
    assert not any(task.startswith("Design surveys") for task in tasks)  # the least important
    nurse = repo.tasks(RN)
    assert nurse[0].startswith("Administer medications")
    # Two sentences in the file; one is shown.
    assert nurse[1] == "Monitor, record, and report symptoms or changes in patients' conditions."
    # A rating flagged "Recommend Suppress" is not used, so that task sorts last.
    assert nurse[-1].startswith("Direct or coordinate infection control")
    assert repo.tasks(RN, limit=2) == nurse[:2]


def test_without_ratings_tasks_keep_file_order(tmp_path) -> None:
    repo, _ = build(tmp_path)
    assert [task.split()[0] for task in repo.tasks(EL)] == ["Maintain", "Connect", "Repair"]
    source = copy_fixture(tmp_path)
    (source / "task_ratings.csv").unlink()
    other = tmp_path / "other"
    other.mkdir()
    repo, counts = build(other, source)
    assert counts["tasks"] == 13
    # Core tasks first, then file order: the supplemental "Design surveys" row comes last.
    assert [task.split()[0].rstrip(",") for task in repo.tasks(DS, limit=6)] == [
        "Analyze", "Apply", "Clean", "Deliver", "Identify", "Design"]


def test_a_missing_task_file_never_fails_the_build(tmp_path, caplog) -> None:
    source = copy_fixture(tmp_path)
    (source / "task_statements.csv").unlink()
    with caplog.at_level(logging.WARNING):
        repo, counts = build(tmp_path, source)
    assert counts["tasks"] == 0 and counts["occupations"] == 3
    assert repo.tasks(DS) == []
    assert "task_statements.csv is not in the O*NET download" in caplog.text


def test_unusable_task_files_are_skipped_with_a_warning(tmp_path, caplog) -> None:
    for number, content in enumerate((
        "",                                                     # empty file
        "Code,Statement\n15-2051.00,Analyze data.\n",           # no column we can call the task
        "O*NET-SOC Code,Task\n\"15-2051.00,\"unclosed",          # broken quoting
        b"\xff\xfe\x00bad".decode("latin-1"),                   # not a table at all
    )):
        folder = tmp_path / f"case{number}"
        folder.mkdir()
        source = copy_fixture(folder)
        (source / "task_statements.csv").write_text(content, encoding="utf-8")
        with caplog.at_level(logging.WARNING):
            repo, counts = build(folder, source)
        assert counts["tasks"] == 0, number
        assert repo.tasks(DS) == []
        assert repo.occupation(DS) is not None
    assert "will be hidden" in caplog.text


def test_task_columns_are_found_by_name_not_position(tmp_path) -> None:
    source = copy_fixture(tmp_path)
    (source / "task_statements.csv").write_text(
        "Date,Task,Extra,O*NET-SOC Code\n"
        "08/2026,Wire a panel.,x,47-2111.00\n"
        "08/2026,,x,47-2111.00\n"                 # blank task
        "08/2026,Wire a panel.,x,47-2111.00\n"    # repeated
        "08/2026,Test circuits.\n",               # short row
        encoding="utf-8")
    # Ratings whose header has a different scale column are simply not used.
    (source / "task_ratings.csv").write_text("O*NET-SOC Code,Task ID,Value\n", encoding="utf-8")
    repo, counts = build(tmp_path, source)
    assert counts["tasks"] == 1
    assert repo.tasks("47-2111.00") == ["Wire a panel."]


def test_an_older_database_without_the_table_returns_no_tasks(tmp_path) -> None:
    repo, _ = build(tmp_path)
    with sqlite3.connect(repo.path) as db:
        db.execute("DROP TABLE tasks")
    assert repo.tasks(DS) == []


def test_one_sentence() -> None:
    assert one_sentence("Record vital signs. Then report them.") == "Record vital signs."
    assert one_sentence("Use tools (e.g. Saws or drills) to cut. Clean up.") == (
        "Use tools (e.g. Saws or drills) to cut.")
    assert one_sentence("  Maintain   records  ") == "Maintain records"
    long = "Coordinate " + "very " * 60 + "long work."
    assert len(one_sentence(long)) <= 200 and one_sentence(long).endswith("…")
