"""Lists ranked by BLS figures hold base occupations only.

O*NET's detailed sub-occupations (codes not ending ".00", such as 41-4011.07 Solar Sales
Representatives) inherit their parent's BLS pay and openings. Ranked by those figures they
would outrank mainstream jobs, so field browse and the general list leave them out. Search
still finds them.
"""

import sqlite3
from pathlib import Path

from app.careers.families import FIELD_SOC_PREFIXES
from app.pathways.destinations import rank_destinations
from app.repositories.careers import CareerRepository
from app.schemas.pathways import DestinationsRequest

DS, RN, EL = "15-2051.00", "29-1141.00", "47-2111.00"
# Made-up sub-occupations of the three sample jobs, each with its parent's BLS row.
SUBS = {
    "15-2051.01": ("Business Intelligence Analysts", DS),
    "29-1141.04": ("Clinical Nurse Specialists", RN),
    "47-2111.07": ("Solar Wiring Installers", EL),
}


def add_sub_occupations(db_path: Path) -> None:
    """Copy each parent's occupation and BLS rows under a sub-occupation code and title."""
    with sqlite3.connect(db_path) as db:
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master")}
        for table in ("occupations", "occupation_outlook"):
            if table not in tables:
                continue
            columns = [row[1] for row in db.execute(f"PRAGMA table_info({table})")]
            for soc, (title, parent) in SUBS.items():
                row = db.execute(f"SELECT * FROM {table} WHERE soc = ?", (parent,)).fetchone()
                if row is None:
                    continue
                values = dict(zip(columns, row, strict=True))
                values["soc"] = soc
                if "title" in values:
                    values["title"] = title
                if values.get("annual_openings") is not None:
                    # Even with more openings than any real job, a sub-occupation is not ranked.
                    values["annual_openings"] = values["annual_openings"] * 10
                marks = ", ".join("?" for _ in columns)
                db.execute(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({marks})",
                           [values[name] for name in columns])
        # Search reads job_titles: each sub-occupation is findable by its own title.
        for soc, (title, _) in SUBS.items():
            db.execute("INSERT INTO job_titles (soc, title, title_lc) VALUES (?, ?, ?)",
                       (soc, title, title.casefold()))


def no_match(text, db_path, top):
    return []


def rank(db: Path, **fields):
    return rank_destinations(CareerRepository(db), DestinationsRequest(**fields), db, no_match)


def socs(response) -> list[str]:
    return [card.soc for card in response.results]


def test_field_browse_ranks_base_occupations_only(pathways_db: Path) -> None:
    add_sub_occupations(pathways_db)
    repo = CareerRepository(pathways_db)
    assert repo.field_socs("Technology") == [DS]
    assert repo.field_socs("Healthcare") == [RN]
    assert repo.field_socs("Trades") == [EL]
    assert socs(rank(pathways_db, field="Technology")) == [DS]
    assert socs(rank(pathways_db, field="Trades")) == [EL]


def test_general_list_ranks_base_occupations_only(pathways_db: Path) -> None:
    add_sub_occupations(pathways_db)
    assert CareerRepository(pathways_db).general_socs() == [RN, EL, DS]
    response = rank(pathways_db)
    assert response.generic and socs(response) == [RN, EL, DS]


def test_survey_fields_rank_base_occupations_only(pathways_db: Path) -> None:
    add_sub_occupations(pathways_db)
    response = rank(pathways_db, survey_scores={"Trades": 90, "Healthcare": 70})
    assert set(socs(response)) == {EL, RN}


def test_field_browse_without_bls_data_also_lists_base_occupations(career_db: Path) -> None:
    add_sub_occupations(career_db)
    repo = CareerRepository(career_db)
    assert repo.field_socs("Trades") == [EL]
    assert repo.general_socs() == []


def test_search_still_finds_a_sub_occupation(pathways_db: Path) -> None:
    add_sub_occupations(pathways_db)
    response = rank(pathways_db, query="solar wiring")
    assert socs(response)[0] == "47-2111.07"
    assert response.results[0].title == "Solar Wiring Installers"


def test_all_fields_hold_no_sub_occupation(pathways_db: Path) -> None:
    add_sub_occupations(pathways_db)
    repo = CareerRepository(pathways_db)
    listed = [soc for field in FIELD_SOC_PREFIXES for soc in repo.field_socs(field)]
    assert listed and all(soc.endswith(".00") for soc in listed)
