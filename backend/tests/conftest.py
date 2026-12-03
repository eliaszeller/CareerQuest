import csv
from pathlib import Path

import pytest

from app.careers.build import build_career_db
from app.core.config import get_settings

ONET_FIXTURE = Path(__file__).parent / "fixtures" / "onet_mini"


def _use_db(monkeypatch, path: Path) -> None:
    monkeypatch.setenv("CAREER_DB_PATH", str(path))
    get_settings.cache_clear()


def use_resume_model(monkeypatch, path: Path) -> None:
    monkeypatch.setenv("RESUME_MODEL_PATH", str(path))
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def no_career_db(tmp_path_factory, monkeypatch):
    """Keep tests independent of any careers.db or model built on the developer's machine."""
    missing = tmp_path_factory.mktemp("no-data")
    monkeypatch.setenv("RESUME_MODEL_PATH", str(missing / "missing.joblib"))
    monkeypatch.setenv("TEXT_MODEL_URL", "")  # explanations use the template in tests
    monkeypatch.setenv("TEXT_MODEL_ENABLED", "false")  # an empty URL stays off in tests
    monkeypatch.setenv("TEXT_MODEL_API_KEY", "")  # never send a developer's real key
    _use_db(monkeypatch, missing / "missing.db")
    yield
    get_settings.cache_clear()


@pytest.fixture
def career_db(tmp_path, monkeypatch) -> Path:
    target = tmp_path / "careers.db"
    build_career_db(ONET_FIXTURE, target)
    _use_db(monkeypatch, target)
    return target


BLS_FIXTURE = Path(__file__).parent / "fixtures" / "bls_mini.csv"


@pytest.fixture
def pathways_db(tmp_path, monkeypatch) -> Path:
    """The three-occupation O*NET sample plus test-only BLS pay and outlook."""
    target = tmp_path / "careers.db"
    build_career_db(ONET_FIXTURE, target, BLS_FIXTURE)
    _use_db(monkeypatch, target)
    return target


# Sample data for demos, the browser tests and the milestone and chat tests: seventeen
# occupations with tasks, related occupations and pay (see the README in the folder).
ONET_DEMO = Path(__file__).parent / "fixtures" / "onet_demo"
BLS_DEMO = ONET_DEMO / "bls_occupations.csv"


@pytest.fixture(scope="session")
def demo_db_file(tmp_path_factory) -> Path:
    target = tmp_path_factory.mktemp("demo") / "careers.db"
    build_career_db(ONET_DEMO, target, BLS_DEMO)
    return target


@pytest.fixture
def demo_db(demo_db_file, monkeypatch) -> Path:
    """The demo occupations, built once per test run and opened read-only."""
    _use_db(monkeypatch, demo_db_file)
    return demo_db_file


# BLS's wording for the entry education of each hand-written route, by code prefix. Only the
# shape matters here: these rows exist so every route in route_overrides.v1.json can be
# loaded through the real plan and chat code in the sweeps.
_DIPLOMA = "High school diploma or equivalent"
_ON_THE_JOB = "Moderate-term on-the-job training"
_SWEEP_EDUCATION = (("29-12", "Doctoral or professional degree", "Internship/residency"),
                    ("23-", "Doctoral or professional degree", "None"),
                    ("29-1051", "Doctoral or professional degree", "None"),
                    ("29-1123", "Doctoral or professional degree", "None"),
                    ("29-1071", "Master's degree", "None"),
                    ("29-1171", "Master's degree", "None"),
                    ("29-1292", "Associate's degree", "None"),
                    ("33-", _DIPLOMA, _ON_THE_JOB),
                    ("47-", _DIPLOMA, "Apprenticeship"),
                    ("49-", "Postsecondary nondegree award", "Long-term on-the-job training"),
                    ("51-", _DIPLOMA, _ON_THE_JOB),
                    ("", "Bachelor's degree", "None"))


def build_overrides_db(folder: Path) -> Path:
    """A career database holding every occupation in the routes file, with sample values.

    Each occupation gets two tasks, two related occupations and a pay row, so "About this
    job", the milestones and every chat answer have something to work with.
    """
    from app.pathways.trails import load_overrides

    source = folder / "onet_overrides"
    source.mkdir(parents=True)
    codes = sorted(load_overrides())
    titles = {code: load_overrides()[code].get("title") or f"Occupation {code}" for code in codes}

    def write(name: str, header: list[str], rows: list[list]) -> None:
        with (source / name).open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle, lineterminator="\n")
            writer.writerow(header)
            writer.writerows(rows)

    soc = "O*NET-SOC Code"
    rating = [soc, "Title", "Element ID", "Element Name", "Scale ID", "Scale Name",
              "Data Value", "N", "Standard Error", "Lower CI Bound", "Upper CI Bound",
              "Recommend Suppress", "Not Relevant", "Date", "Domain Source"]
    write("occupation_data.csv", [soc, "Title", "Description"],
          [[f"{code}.00", titles[code], f"Sample description for {titles[code]}."]
           for code in codes])
    write("job_titles.csv", [soc, "Title", "Job Title", "Short Title", "Source(s)"], [])
    write("job_zones.csv", [soc, "Title", "Job Zone", "Date", "Domain Source"],
          [[f"{code}.00", titles[code], 4, "08/2026", "Analyst"] for code in codes])
    for name in ("essential_skills.csv", "transferable_skills.csv", "knowledge.csv"):
        write(name, rating, [])
    write("software_skills.csv", [soc, "Title", "Workplace Example", "Element ID",
                                  "Element Name", "Hot Technology", "In Demand"], [])
    write("related_occupations.csv", [soc, "Title", "Related O*NET-SOC Code", "Related Title",
                                      "Relatedness Tier", "Index"],
          [[f"{code}.00", titles[code], f"{codes[(index + step) % len(codes)]}.00", "x",
            "Primary-Short", step]
           for index, code in enumerate(codes) for step in range(1, 9)])
    write("task_statements.csv", [soc, "Title", "Task ID", "Task", "Task Type",
                                  "Incumbents Responding", "Date", "Domain Source"],
          [[f"{code}.00", titles[code], 1000 + 2 * index + extra,
            f"Sample task {'one' if extra == 0 else 'two'} for this job.", "Core", 50,
            "08/2026", "Incumbent"] for index, code in enumerate(codes) for extra in (0, 1)])
    rows = [["00-0000", "Total, all occupations (SAMPLE DATA)", 1000000, 4.0, 100000, 50000,
             30000, 38000, 70000, 100000, 0, "", "", "", 2024]]
    for index, code in enumerate(codes):
        education, training = next((level, kind) for prefix, level, kind in _SWEEP_EDUCATION
                                   if code.startswith(prefix))
        doctor = code.startswith("29-12")
        median = 239200 if doctor else 45000 + 3000 * (index % 20)
        rows.append([code, f"{titles[code]} (SAMPLE DATA)", 100000, 5.0, 9000, median,
                     round(median * 0.6), round(median * 0.8),
                     median if doctor else round(median * 1.3),
                     median if doctor else round(median * 1.6), int(doctor), education, "None",
                     training, 2024])
    write("bls.csv", ["soc6", "title", "employment", "growth_pct", "annual_openings", "median",
                      "p10", "p25", "p75", "p90", "top_coded", "education", "experience",
                      "training", "wage_year"], rows)
    target = folder / "overrides.db"
    build_career_db(source, target, source / "bls.csv")
    return target


@pytest.fixture(scope="session")
def overrides_db_file(tmp_path_factory) -> Path:
    return build_overrides_db(tmp_path_factory.mktemp("overrides"))
