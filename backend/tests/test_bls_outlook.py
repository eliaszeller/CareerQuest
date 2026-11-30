"""BLS parser and loader. The workbook is built here so no binary fixture is committed."""

import csv
import sqlite3
from pathlib import Path

import pytest

from app.careers.build import build_career_db
from app.careers.outlook import (
    BlsSourceError,
    build_bls_csv,
    education_level,
    load_outlook,
    load_outlook_file,
    parse_oews,
    parse_projections,
    read_csv,
)
from tests.conftest import BLS_FIXTURE, ONET_FIXTURE

openpyxl = pytest.importorskip("openpyxl")

PROJECTION_HEADER = [
    "2024 National Employment Matrix title", "2024 National Employment Matrix code",
    "Occupation type", "Employment, 2024", "Employment, 2034",
    "Employment change, numeric, 2024–34", "Employment change, percent, 2024–34",
    "Occupational openings, 2024–34 annual average", "Median annual wage, dollars, 2024[1]",
    "Typical education needed for entry", "Work experience in a related occupation",
    "Typical on-the-job training needed to attain competency in the occupation",
]
PROJECTION_ROWS = [
    ["Total, all occupations", "00-0000", "Summary", 170000.0, 175000.0, 5000.0, 3.1, 19000.0,
     49500, "—", "—", "—"],
    ["Computer and mathematical occupations", "15-0000", "Summary", 5500.0, 6100.0, 600.0, 10.9,
     400.0, 105000, "—", "—", "—"],
    ["Data scientists", "15-2051", "Line item", 245.9, 328.3, 82.4, 33.5, 23.4, 112590,
     "Bachelor's degree", "None", "None"],
    ["Registered nurses", "29-1141", "Line item", 3391.0, 3557.9, 166.9, 4.9, 189.1, "93,600",
     "Bachelor's degree", "None", "None"],
    ["Electricians", "47-2111", "Line item", 818.7, 896.6, 77.9, 9.5, 81.0, 62350,
     "High school diploma or equivalent", "None", "Apprenticeship"],
    ["Buyers and purchasing agents", "13-1020", "Line item", 500.0, 520.0, 20.0, 4.0, 45.0,
     75000, "Bachelor's degree", "None", "Moderate-term on-the-job training"],
    ["Surgeons, all other", "29-1249", "Line item", 30.0, 31.0, 1.0, 3.3, 0.9, ">=239,200",
     "Doctoral or professional degree", "None", "Internship/residency"],
    ["Actors", "27-2011", "Line item", 60.0, 62.0, 2.0, 3.3, 6.0, "—",
     "Some college, no degree", "None", "Long-term on-the-job training"],
]
OEWS_HEADER = ["AREA", "AREA_TITLE", "OCC_CODE", "OCC_TITLE", "O_GROUP", "TOT_EMP", "A_MEAN",
               "A_PCT10", "A_PCT25", "A_MEDIAN", "A_PCT75", "A_PCT90"]
OEWS_ROWS = [
    [99, "U.S.", "00-0000", "All Occupations", "total", 150000000, 67000, 30000, 37000, 49500,
     78000, 121000],
    [99, "U.S.", "15-0000", "Computer and Mathematical", "major", 5000000, 110000, 50000, 70000,
     105000, 140000, 180000],
    [99, "U.S.", "15-2051", "Data Scientists", "detailed", 230000, 120000, 63650, 83000, 112590,
     145000, 194410],
    [99, "U.S.", "29-1141", "Registered Nurses", "detailed", 3200000, 98000, 66000, 76000, 93600,
     107000, 135000],
    [99, "U.S.", "47-2111", "Electricians", "detailed", 760000, 69000, 39000, 48000, 62350,
     80000, 106000],
    [99, "U.S.", "13-1020", "Buyers and Purchasing Agents", "broad", 480000, 79000, 45000,
     58000, 75000, 96000, 124000],
    [99, "U.S.", "29-1249", "Surgeons, All Other", "detailed", 28000, 371000, 90000, 180000,
     "#", "#", "#"],
    [99, "U.S.", "27-2011", "Actors", "detailed", 50000, "*", "*", "*", "*", "*", "*"],
]


@pytest.fixture
def workbooks(tmp_path: Path) -> tuple[Path, Path]:
    """Files laid out like the BLS downloads: title rows above the header, footnotes below."""
    projections = openpyxl.Workbook()
    cover = projections.active
    cover.title = "Index"
    cover.append(["Employment Projections tables"])
    sheet = projections.create_sheet("Table 1.2")
    sheet.append(["Table 1.2 Occupational projections, 2024–34, and worker characteristics, "
                  "2024 (Numbers in thousands)"])
    sheet.append([])
    sheet.append(PROJECTION_HEADER)
    for row in PROJECTION_ROWS:
        sheet.append(row)
    sheet.append([])
    sheet.append(["Footnotes:"])
    sheet.append(["[1] Data are from the Occupational Employment and Wage Statistics program."])
    sheet.append(["Source: Employment Projections program, U.S. Bureau of Labor Statistics"])
    projections_path = tmp_path / "occupation.xlsx"
    projections.save(projections_path)

    oews = openpyxl.Workbook()
    data = oews.active
    data.title = "national_M2024_dl"
    data.append(OEWS_HEADER)
    for row in OEWS_ROWS:
        data.append(row)
    oews_path = tmp_path / "national_M2024_dl.xlsx"
    oews.save(oews_path)
    return projections_path, oews_path


def test_projections_parser_finds_header_and_keeps_line_items(workbooks) -> None:
    rows = parse_projections(workbooks[0])
    # Summary rows are dropped, except the all-occupations total used as the pay yardstick.
    assert set(rows) == {"00-0000", "15-2051", "29-1141", "47-2111", "13-1020", "29-1249",
                         "27-2011"}
    nurses = rows["29-1141"]
    assert nurses.employment == 3_391_000  # published in thousands
    assert nurses.annual_openings == 189_100
    assert nurses.growth_pct == 4.9
    assert nurses.median == 93_600  # "93,600" as text
    assert nurses.education == "Bachelor's degree"
    assert nurses.wage_year == 2024
    assert rows["47-2111"].training == "Apprenticeship"
    assert rows["29-1249"].median == 239_200 and rows["29-1249"].top_coded
    assert rows["27-2011"].median is None


def test_oews_parser_handles_missing_and_top_coded_wages(workbooks) -> None:
    wages = parse_oews(workbooks[1], cap=239_200)
    assert "15-0000" not in wages  # major groups are not occupations
    assert wages["15-2051"] == {"p10": 63650, "p25": 83000, "median": 112590, "p75": 145000,
                                "p90": 194410, "top_coded": False}
    assert wages["29-1249"]["p25"] == 180000
    assert wages["29-1249"]["median"] == wages["29-1249"]["p90"] == 239_200
    assert wages["29-1249"]["top_coded"] is True
    assert wages["27-2011"]["median"] is None and wages["27-2011"]["top_coded"] is False
    assert wages["13-1020"]["median"] == 75000  # broad rows kept for broad line items


def test_build_csv_then_load_into_careers_db(workbooks, tmp_path: Path) -> None:
    target = tmp_path / "bls_occupations.csv"
    counts = build_bls_csv(workbooks[0], workbooks[1], target)
    assert counts == {"occupations": 6, "with_median": 5, "with_percentiles": 5, "top_coded": 1,
                      "wage_cap": 239_200}
    with target.open(encoding="utf-8", newline="") as handle:
        table = {row["soc6"]: row for row in csv.DictReader(handle)}
    assert list(next(iter(table.values()))) == [
        "soc6", "title", "employment", "growth_pct", "annual_openings", "median", "p10", "p25",
        "p75", "p90", "top_coded", "education", "experience", "training", "wage_year"]
    assert table["29-1249"]["top_coded"] == "1" and table["29-1249"]["p90"] == "239200"
    assert table["27-2011"]["median"] == ""
    assert {row.soc6 for row in read_csv(target)} == set(table)

    db_path = tmp_path / "careers.db"
    counts = build_career_db(ONET_FIXTURE, db_path, target)
    assert counts["occupation_outlook"] == 3
    with sqlite3.connect(db_path) as db:
        row = db.execute("SELECT soc6, median, p90, annual_openings, education, top_coded "
                         "FROM occupation_outlook WHERE soc = '15-2051.00'").fetchone()
        meta = dict(db.execute("SELECT key, value FROM meta WHERE key LIKE 'bls_%'"))
    assert row == ("15-2051", 112590, 194410, 23400, "Bachelor's degree", 0)
    assert meta["bls_all_median"] == "49500" and meta["bls_all_growth"] == "3.1"
    assert meta["bls_license"] == "Public domain"


def test_projections_without_oews_and_as_csv(workbooks, tmp_path: Path) -> None:
    as_csv = tmp_path / "table_1_2.csv"
    with as_csv.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["Table 1.2 Occupational projections (Numbers in thousands)"])
        writer.writerow(PROJECTION_HEADER)
        writer.writerows(PROJECTION_ROWS)
        writer.writerow(["Footnotes:"])
    assert parse_projections(as_csv) == parse_projections(workbooks[0])
    target = tmp_path / "out.csv"
    counts = build_bls_csv(as_csv, None, target)
    assert counts["with_percentiles"] == 0 and counts["with_median"] == 5


def test_renamed_years_still_match(tmp_path: Path) -> None:
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Some title"])
    sheet.append([h.replace("2024", "2025").replace("34", "35") for h in PROJECTION_HEADER])
    sheet.append(PROJECTION_ROWS[2])
    path = tmp_path / "next_year.xlsx"
    book.save(path)
    rows = parse_projections(path)
    assert rows["15-2051"].employment == 245_900 and rows["15-2051"].wage_year == 2025


def test_wrong_table_error_lists_the_headers_found(tmp_path: Path) -> None:
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Table 1.1 Employment by major occupational group"])
    sheet.append(["Title", "Code", "Employment, 2024", "Percent distribution"])
    sheet.append(["Management occupations", "11-0000", 100.0, 5.0])
    path = tmp_path / "wrong.xlsx"
    book.save(path)
    with pytest.raises(BlsSourceError) as error:
        parse_projections(path)
    message = str(error.value)
    assert "education" in message and "percent distribution" in message and "wrong.xlsx" in message

    with pytest.raises(BlsSourceError, match="does not exist"):
        parse_projections(tmp_path / "missing.xlsx")
    old = tmp_path / "old.xls"
    old.write_bytes(b"not a real workbook")
    with pytest.raises(BlsSourceError, match="xlsx or .csv"):
        parse_projections(old)


def test_whole_job_units_are_rejected(tmp_path: Path) -> None:
    path = tmp_path / "units.csv"
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(PROJECTION_HEADER)
        writer.writerow(["Registered nurses", "29-1141", "Line item", 3391000, 3557900, 166900,
                         4.9, 189100, 93600, "Bachelor's degree", "None", "None"])
    with pytest.raises(BlsSourceError, match="thousands"):
        parse_projections(path)


def test_education_levels_and_broad_code_join(tmp_path: Path) -> None:
    assert education_level("No formal educational credential") == "none"
    assert education_level("High school diploma or equivalent") == "high_school"
    assert education_level("Some college, no degree") == "some_college"
    assert education_level("Postsecondary nondegree award") == "certificate"
    assert education_level("Associate's degree") == "associate"
    assert education_level("Bachelor's degree") == "bachelors"
    assert education_level("Master's degree") == "masters"
    assert education_level("Doctoral or professional degree") == "doctoral_professional"
    assert education_level("—") is None

    # The committed fixture loads, and reloading replaces rather than duplicates.
    db_path = tmp_path / "careers.db"
    build_career_db(ONET_FIXTURE, db_path)
    assert load_outlook_file(db_path, BLS_FIXTURE) == 3
    assert load_outlook_file(db_path, BLS_FIXTURE) == 3
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM occupation_outlook").fetchone() == (3,)


def test_onet_codes_fall_back_to_the_broad_bls_group(workbooks, tmp_path: Path) -> None:
    target = tmp_path / "bls.csv"
    build_bls_csv(workbooks[0], workbooks[1], target)
    db = sqlite3.connect(":memory:")
    db.executescript(
        "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);"
        "CREATE TABLE occupations (soc TEXT PRIMARY KEY);"
        "INSERT INTO occupations VALUES ('13-1021.00'), ('13-1023.00'), ('15-2051.01'), "
        "('11-1011.00');")
    assert load_outlook(db, target) == 3
    rows = dict(db.execute("SELECT soc, soc6 FROM occupation_outlook"))
    assert rows == {"13-1021.00": "13-1020", "13-1023.00": "13-1020", "15-2051.01": "15-2051"}
    db.close()


def test_sample_data_is_named_as_sample_in_the_sources(tmp_path: Path) -> None:
    """The demo fixture is not O*NET's or BLS's data, and a database built from it says so."""
    from app.repositories.careers import CareerRepository
    from tests.conftest import BLS_DEMO, ONET_DEMO

    target = tmp_path / "demo.db"
    counts = build_career_db(ONET_DEMO, target, BLS_DEMO)
    assert counts["occupations"] == counts["occupation_outlook"] == 17 and counts["tasks"] > 60
    repo = CareerRepository(target)
    assert repo.source().name == "Sample data in the layout of the O*NET 31.0 Database"
    assert repo.source().attribution.startswith("SAMPLE DATA for demos and tests.")
    bls = repo.outlook_source()
    assert bls.name == "Sample pay and outlook values (not BLS figures)"
    assert bls.version == "sample values" and "not BLS figures" in bls.attribution
    assert (ONET_DEMO / "README.md").read_text(encoding="utf-8").startswith("# Sample data")
    # The physician row is top-coded, and the real fixtures keep the real source names.
    doctor = repo.facts(["29-1216.00"])["29-1216.00"].outlook
    assert doctor.top_coded and doctor.median == doctor.p90 == 239200
    plain = tmp_path / "plain.db"
    build_career_db(ONET_FIXTURE, plain, Path(__file__).parent / "fixtures" / "bls_mini.csv")
    assert CareerRepository(plain).source().name == "O*NET 31.0 Database"
    assert CareerRepository(plain).outlook_source().name.startswith("U.S. Bureau of Labor")
