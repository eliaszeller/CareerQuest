"""BLS pay and outlook: read the published tables, write one small CSV, load it into careers.db.

Two BLS files feed this (both public domain):

* Employment Projections, Table 1.2 (occupational projections and worker characteristics):
  employment, growth, openings, median wage, entry education, experience and training.
* OEWS national file (optional): the 10th to 90th wage percentiles.

BLS renames columns with every release ("Employment, 2024" becomes "Employment, 2025") and
puts title rows above the header, so nothing here depends on exact names or positions. The
header row is found by scanning and columns are matched by keyword. When a file cannot be
read, the error lists the headers that were found so the fix is obvious.
"""

from __future__ import annotations

import csv
import re
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

CSV_COLUMNS = (
    "soc6", "title", "employment", "growth_pct", "annual_openings", "median", "p10", "p25",
    "p75", "p90", "top_coded", "education", "experience", "training", "wage_year",
)
ALL_OCCUPATIONS = "00-0000"
# OEWS prints "#" for wages at or above its reporting cap. The cap is only written out in the
# projections table (">=239,200"); this is the fallback when no row there is top-coded.
DEFAULT_WAGE_CAP = 239_200
CODE = re.compile(r"^\d{2}-\d{4}$")

BLS_SOURCE = {
    "bls_source": "U.S. Bureau of Labor Statistics: Employment Projections and OEWS",
    "bls_license": "Public domain",
    "bls_license_url": "https://www.bls.gov/bls/linksite.htm",
    "bls_attribution": (
        "Pay, projected growth, openings and typical entry requirements come from the U.S. "
        "Bureau of Labor Statistics (Employment Projections; Occupational Employment and Wage "
        "Statistics). National figures; local pay differs. BLS has not reviewed this page."
    ),
}

# A CSV whose all-occupations row is titled with this marker holds sample values, not BLS
# figures (tests/fixtures/onet_demo). The source shown with the data then says so.
SAMPLE_MARKER = "SAMPLE DATA"
SAMPLE_SOURCE = {
    "bls_source": "Sample pay and outlook values (not BLS figures)",
    "bls_license": "Sample data, not for reuse",
    "bls_attribution": (
        "SAMPLE DATA for demos and tests. These pay, growth and openings figures are "
        "illustrative round numbers in the layout of the BLS tables. They are not BLS figures: "
        "do not rely on them or cite them."
    ),
}

# Keyword patterns for each column we want, tried against lower-cased, footnote-free headers.
PROJECTION_COLUMNS = {
    "code": r"matrix code|occupation code|soc code|^code$",
    "title": r"matrix title|occupation title|^title$|^occupation$",
    "type": r"occupation type",
    "employment": r"^employment, \d{4}$",
    "growth": r"employment change.*percent|percent.*employment change|percent change",
    "openings": r"openings",
    "median": r"median annual wage",
    "education": r"typical education|education needed",
    "experience": r"work experience",
    "training": r"on-the-job training",
}
PROJECTION_REQUIRED = ("code", "title", "education")
OEWS_COLUMNS = {
    "code": r"^occ_code$",
    "group": r"^o_group$",
    "p10": r"^a_pct10$",
    "p25": r"^a_pct25$",
    "median": r"^a_median$",
    "p75": r"^a_pct75$",
    "p90": r"^a_pct90$",
    "industry_group": r"^i_group$",
    "area_type": r"^area_type$",
}
OEWS_REQUIRED = ("code", "median")

EDUCATION_LEVELS = (
    # Checked in order: "some college, no degree" must win over the bare word "degree".
    (r"no formal", "none"),
    (r"high school", "high_school"),
    (r"some college", "some_college"),
    (r"nondegree|non-degree|certificate", "certificate"),
    (r"associate", "associate"),
    (r"bachelor", "bachelors"),
    (r"master", "masters"),
    (r"doctoral|professional", "doctoral_professional"),
)


class BlsSourceError(ValueError):
    """A BLS file is missing, unreadable, or does not have the columns this build needs."""


@dataclass(frozen=True)
class OutlookRow:
    """One occupation's BLS figures. Employment and openings are jobs, not thousands."""

    soc6: str
    title: str
    employment: int | None = None
    growth_pct: float | None = None
    annual_openings: int | None = None
    median: int | None = None
    p10: int | None = None
    p25: int | None = None
    p75: int | None = None
    p90: int | None = None
    top_coded: bool = False
    education: str = ""
    experience: str = ""
    training: str = ""
    wage_year: int | None = None


def education_level(text: str | None) -> str | None:
    """Map BLS's entry-education wording to an EducationLevel, or None when unrecognized."""
    low = (text or "").casefold()
    for pattern, level in EDUCATION_LEVELS:
        if re.search(pattern, low):
            return level
    return None


def _clean_header(value: object) -> str:
    text = re.sub(r"\[\d+\]|\(\d+\)", "", str(value if value is not None else ""))
    text = text.replace("–", "-").replace("—", "-")
    return " ".join(text.split()).casefold()


def _sheets(path: Path) -> list[tuple[str, list[list[object]]]]:
    """Every sheet of a workbook (or the one table in a CSV) as rows of raw cell values."""
    if not path.is_file():
        raise BlsSourceError(f"{path} does not exist.")
    suffix = path.suffix.casefold()
    if suffix in (".csv", ".txt"):
        with path.open(encoding="utf-8-sig", newline="") as handle:
            return [(path.name, [list(row) for row in csv.reader(handle)])]
    if suffix not in (".xlsx", ".xlsm"):
        raise BlsSourceError(
            f"{path.name}: expected an .xlsx or .csv file. Old .xls files must be re-saved as "
            ".xlsx or CSV first."
        )
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise BlsSourceError(
            'Reading .xlsx needs openpyxl: python -m pip install -e ".[career]", or save the '
            "table as CSV."
        ) from exc
    try:
        workbook = load_workbook(path, read_only=True, data_only=True)
    except Exception as exc:  # noqa: BLE001 - openpyxl raises many types for a bad file
        raise BlsSourceError(f"{path.name} could not be opened as a workbook: {exc}") from exc
    try:
        sheets = []
        for sheet in workbook.worksheets:
            # Some BLS workbooks record the wrong sheet size; this makes openpyxl rescan.
            if hasattr(sheet, "reset_dimensions"):
                sheet.reset_dimensions()
            sheets.append((sheet.title, [list(row) for row in sheet.iter_rows(values_only=True)]))
        return sheets
    finally:
        workbook.close()


def _match_columns(row: list[object], patterns: dict[str, str]) -> dict[str, int]:
    found: dict[str, int] = {}
    for index, cell in enumerate(row):
        header = _clean_header(cell)
        if not header:
            continue
        for name, pattern in patterns.items():
            if name not in found and re.search(pattern, header):
                found[name] = index
                break
    return found


def _find_table(path: Path, patterns: dict[str, str], required: tuple[str, ...],
                prefer_sheet: str = "") -> tuple[list[list[object]], int, dict[str, int]]:
    """Locate the header row. Returns (rows, header index, column positions)."""
    best: tuple[int, list[list[object]], int, dict[str, int]] | None = None
    closest: tuple[int, str, list[str]] = (-1, "", [])
    for name, rows in _sheets(path):
        for index, row in enumerate(rows[:60]):
            columns = _match_columns(row, patterns)
            headers = [_clean_header(cell) for cell in row if _clean_header(cell)]
            if len(columns) > closest[0]:
                closest = (len(columns), name, headers)
            if all(key in columns for key in required):
                score = len(columns) + (100 if prefer_sheet and prefer_sheet in name else 0)
                if best is None or score > best[0]:
                    best = (score, rows, index, columns)
                break
    if best is None:
        wanted = ", ".join(required)
        raise BlsSourceError(
            f"{path.name}: no header row with the columns we need ({wanted}). The closest row "
            f"(sheet {closest[1]!r}) had these headers: {closest[2] or 'none'}. Check that this "
            "is the right BLS table."
        )
    return best[1], best[2], best[3]


def _cell(row: list[object], columns: dict[str, int], name: str) -> object:
    index = columns.get(name)
    return row[index] if index is not None and index < len(row) else None


def _text(value: object) -> str:
    return " ".join(str(value).split()) if value is not None else ""


def _number(value: object) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace("$", "").replace("−", "-")
    try:
        return float(text)
    except ValueError:
        return None


def _wage(value: object, cap: int | None) -> tuple[int | None, bool]:
    """(annual wage, top-coded). ">=239,200" and "#" mean "at least the cap"."""
    text = _text(value)
    floor = re.match(r"^(?:>=|≥|>)\s*\$?([\d,]+(?:\.\d+)?)", text)
    if floor:
        return round(float(floor.group(1).replace(",", ""))), True
    if text == "#":
        return cap, cap is not None
    number = _number(value)
    return (round(number) if number is not None and number > 0 else None), False


def _thousands(value: object) -> int | None:
    number = _number(value)
    return round(number * 1000) if number is not None else None


def parse_projections(path: Path) -> dict[str, OutlookRow]:
    """Line-item occupations from Employment Projections Table 1.2, keyed by six-digit SOC.

    The all-occupations total (00-0000) is kept too: its median is the yardstick for the
    general destination list.
    """
    rows, header_index, columns = _find_table(path, PROJECTION_COLUMNS, PROJECTION_REQUIRED,
                                              prefer_sheet="1.2")
    header = rows[header_index]
    wage_year = None
    if "median" in columns:
        year = re.search(r"(20\d{2})", _clean_header(header[columns["median"]]))
        wage_year = int(year.group(1)) if year else None
    # "Employment, 2024" and "Employment, 2034" both match; the base year is the earlier one.
    employment = [
        (int(re.search(r"\d{4}", _clean_header(cell)).group()), index)
        for index, cell in enumerate(header)
        if re.search(PROJECTION_COLUMNS["employment"], _clean_header(cell))
    ]
    if employment:
        columns["employment"] = min(employment)[1]

    result: dict[str, OutlookRow] = {}
    for row in rows[header_index + 1:]:
        code = _text(_cell(row, columns, "code"))
        if not CODE.match(code):
            continue  # blank lines, footnotes and source notes
        kind = _text(_cell(row, columns, "type")).casefold()
        # Without the type column, keep everything except major groups; the join to O*NET
        # codes ignores any summary rows that slip through.
        summary = (kind and "line" not in kind) or (not kind and code.endswith("-0000"))
        if code != ALL_OCCUPATIONS and summary:
            continue
        median, top_coded = _wage(_cell(row, columns, "median"), None)
        growth = _number(_cell(row, columns, "growth"))
        result[code] = OutlookRow(
            soc6=code,
            title=_text(_cell(row, columns, "title")),
            employment=_thousands(_cell(row, columns, "employment")),
            growth_pct=round(growth, 1) if growth is not None else None,
            annual_openings=_thousands(_cell(row, columns, "openings")),
            median=median,
            top_coded=top_coded,
            education=_text(_cell(row, columns, "education")),
            experience=_text(_cell(row, columns, "experience")),
            training=_text(_cell(row, columns, "training")),
            wage_year=wage_year,
        )
    items = [row for code, row in result.items() if code != ALL_OCCUPATIONS]
    if not items:
        raise BlsSourceError(f"{path.name}: the header was found but no occupation rows "
                             "followed it.")
    largest = max((row.employment or 0) for row in items)
    if largest > 50_000_000:
        raise BlsSourceError(
            f"{path.name}: employment looks like whole jobs, not thousands (largest value "
            f"{largest // 1000:,}). This build expects BLS's published units (thousands)."
        )
    return result


def parse_oews(path: Path, cap: int | None = DEFAULT_WAGE_CAP) -> dict[str, dict[str, object]]:
    """Annual wage percentiles from the OEWS national file, keyed by six-digit SOC.

    Detailed and broad rows are both kept because a few projections line items use broad
    codes (for example 13-1020). "*" (not published) becomes missing; "#" becomes the cap.
    """
    rows, header_index, columns = _find_table(path, OEWS_COLUMNS, OEWS_REQUIRED)
    result: dict[str, dict[str, object]] = {}
    for row in rows[header_index + 1:]:
        code = _text(_cell(row, columns, "code"))
        group = _text(_cell(row, columns, "group")).casefold()
        if not CODE.match(code) or (group and group not in ("detailed", "broad", "total")):
            continue
        industry = _text(_cell(row, columns, "industry_group")).casefold()
        area = _text(_cell(row, columns, "area_type"))
        if (industry and industry != "cross-industry") or (area and area not in ("1", "1.0")):
            continue  # the all-data file also lists every industry and state
        if code in result and group != "detailed":
            continue
        wages: dict[str, object] = {"top_coded": False}
        for name in ("p10", "p25", "median", "p75", "p90"):
            wages[name], capped = _wage(_cell(row, columns, name), cap)
            wages["top_coded"] = bool(wages["top_coded"]) or capped
        result[code] = wages
    if not result:
        raise BlsSourceError(f"{path.name}: the header was found but no occupation rows "
                             "followed it.")
    return result


def combine(projections: dict[str, OutlookRow], oews: dict[str, dict[str, object]] | None
            ) -> list[OutlookRow]:
    """Add OEWS percentiles to the projections rows. OEWS wins for the median when it has one."""
    rows = []
    for code in sorted(projections):
        row = projections[code]
        wages = (oews or {}).get(code)
        if wages:
            values = {name: wages[name] for name in ("p10", "p25", "p75", "p90")}
            median = wages["median"] if wages["median"] is not None else row.median
            row = OutlookRow(**{**row.__dict__, **values, "median": median,
                                "top_coded": row.top_coded or bool(wages["top_coded"])})
        rows.append(row)
    return rows


def wage_cap(projections: dict[str, OutlookRow]) -> int | None:
    """The top-coding cap as printed in the projections table, when any row shows it."""
    caps = [row.median for row in projections.values() if row.top_coded and row.median]
    return max(caps) if caps else None


def write_csv(rows: list[OutlookRow], target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(CSV_COLUMNS)
        for row in rows:
            values = [getattr(row, name) for name in CSV_COLUMNS]
            writer.writerow(["" if v is None else int(v) if isinstance(v, bool) else v
                             for v in values])


def read_csv(path: Path) -> list[OutlookRow]:
    """Read the committed CSV back. Raises BlsSourceError when columns are missing."""
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = set(CSV_COLUMNS) - set(reader.fieldnames or [])
        if missing:
            raise BlsSourceError(f"{path.name} is missing columns: {', '.join(sorted(missing))}. "
                                 "Rebuild it with scripts/build_bls.py.")

        def whole(value: str) -> int | None:
            number = _number(value)
            return round(number) if number is not None else None

        rows = []
        for raw in reader:
            code = (raw["soc6"] or "").strip()
            if not CODE.match(code):
                continue
            rows.append(OutlookRow(
                soc6=code, title=_text(raw["title"]), employment=whole(raw["employment"]),
                growth_pct=_number(raw["growth_pct"]),
                annual_openings=whole(raw["annual_openings"]), median=whole(raw["median"]),
                p10=whole(raw["p10"]), p25=whole(raw["p25"]), p75=whole(raw["p75"]),
                p90=whole(raw["p90"]), top_coded=(raw["top_coded"] or "").strip() == "1",
                education=_text(raw["education"]), experience=_text(raw["experience"]),
                training=_text(raw["training"]), wage_year=whole(raw["wage_year"]),
            ))
    return rows


def build_bls_csv(projections_path: Path, oews_path: Path | None, target: Path,
                  cap: int | None = None) -> dict[str, int]:
    """Parse the BLS files and write the CSV. Returns counts for the build report."""
    projections = parse_projections(projections_path)
    cap = cap or wage_cap(projections) or DEFAULT_WAGE_CAP
    oews = parse_oews(oews_path, cap) if oews_path else None
    rows = combine(projections, oews)
    write_csv(rows, target)
    items = [row for row in rows if row.soc6 != ALL_OCCUPATIONS]
    return {
        "occupations": len(items),
        "with_median": sum(row.median is not None for row in items),
        "with_percentiles": sum(row.p25 is not None for row in items),
        "top_coded": sum(row.top_coded for row in items),
        "wage_cap": cap,
    }


OUTLOOK_SCHEMA = """
DROP TABLE IF EXISTS occupation_outlook;
CREATE TABLE occupation_outlook (
    soc TEXT PRIMARY KEY,
    soc6 TEXT NOT NULL,
    employment INTEGER,
    growth_pct REAL,
    annual_openings INTEGER,
    median INTEGER,
    p10 INTEGER,
    p25 INTEGER,
    p75 INTEGER,
    p90 INTEGER,
    top_coded INTEGER NOT NULL,
    education TEXT NOT NULL,
    experience TEXT NOT NULL,
    training TEXT NOT NULL,
    wage_year INTEGER
);
"""


def load_outlook(db: sqlite3.Connection, csv_path: Path) -> int:
    """Create ``occupation_outlook`` in an open careers.db, one row per O*NET occupation.

    BLS codes have six digits and O*NET adds a suffix (15-2051.00), so each O*NET
    occupation takes the BLS row for its first seven characters, or failing that the broad
    group (13-1020 for 13-1021.00). Returns the number of occupations matched.
    """
    rows = {row.soc6: row for row in read_csv(csv_path)}
    db.executescript(OUTLOOK_SCHEMA)
    matched = []
    for (soc,) in db.execute("SELECT soc FROM occupations ORDER BY soc").fetchall():
        row = rows.get(soc[:7]) or rows.get(soc[:6] + "0")
        if row is None or row.soc6 == ALL_OCCUPATIONS:
            continue
        matched.append((
            soc, row.soc6, row.employment, row.growth_pct, row.annual_openings, row.median,
            row.p10, row.p25, row.p75, row.p90, int(row.top_coded), row.education,
            row.experience, row.training, row.wage_year,
        ))
    db.executemany(
        "INSERT INTO occupation_outlook VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        matched,
    )
    years = sorted({row.wage_year for row in rows.values() if row.wage_year})
    meta = dict(BLS_SOURCE)
    meta["bls_version"] = f"{years[-1]} wages" if years else "undated"
    total = rows.get(ALL_OCCUPATIONS)
    if total and SAMPLE_MARKER in total.title:
        # The demo fixture: say plainly that these are not BLS's figures.
        meta.update(SAMPLE_SOURCE)
        meta["bls_version"] = "sample values"
    db.execute("DELETE FROM meta WHERE key LIKE 'bls_%'")
    if total and total.median:
        meta["bls_all_median"] = str(total.median)
    if total and total.growth_pct is not None:
        meta["bls_all_growth"] = str(total.growth_pct)
    db.executemany("INSERT OR REPLACE INTO meta VALUES (?, ?)", sorted(meta.items()))
    return len(matched)


def load_outlook_file(db_path: Path, csv_path: Path) -> int:
    """Add or refresh the outlook table in an existing careers.db."""
    with closing(sqlite3.connect(db_path)) as db:
        count = load_outlook(db, csv_path)
        db.commit()
    return count
