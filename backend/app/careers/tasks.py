"""O*NET task statements: what a typical week in an occupation includes.

Two files in the O*NET CSV download feed the optional ``tasks`` table:

* ``task_statements.csv``: one row per task (O*NET-SOC Code, Title, Task ID, Task, Task
  Type, Incumbents Responding, Date, Domain Source).
* ``task_ratings.csv`` (optional): ratings per task (O*NET-SOC Code, Title, Task ID, Task,
  Scale ID, Scale Name, Category, Data Value, N, Standard Error, Lower CI Bound, Upper CI
  Bound, Recommend Suppress, Date, Domain Source). Only the importance scale is used.

Those names and columns are from the O*NET 31.0 data dictionary. The files themselves could
not be opened where this was written, so, like ``outlook.py``, nothing here depends on exact
names or positions: columns are matched by keyword, the importance scale is recognised by
its id ("IM") or its name, and anything unreadable is skipped. **This loader never fails
the build.** A missing or unusable file gives an empty table and one warning line, and the
app then hides "A typical week includes".
"""

from __future__ import annotations

import csv
import re
import sqlite3
from collections.abc import Callable, Iterable

STATEMENT_FILE = "task_statements.csv"
RATING_FILE = "task_ratings.csv"

TASKS_SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    soc TEXT NOT NULL,
    task_id TEXT,
    task TEXT NOT NULL,
    core INTEGER,
    importance REAL,
    position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_soc ON tasks(soc);
"""

# Keyword patterns for each column, tried against lower-cased headers.
STATEMENT_COLUMNS = {
    "soc": r"^o\*net-soc code$|soc code|^code$",
    "task_id": r"^task id$",
    "task": r"^task$|^task statement$|^task description$",
    "type": r"^task type$",
}
RATING_COLUMNS = {
    "soc": r"^o\*net-soc code$|soc code|^code$",
    "task_id": r"^task id$",
    "scale": r"^scale id$",
    "scale_name": r"^scale name$",
    "value": r"^data value$",
    "suppress": r"recommend suppress",
}
MAX_TASK = 1000  # the dictionary's column width; a longer cell is not a task statement
# Abbreviations that end in a full stop without ending the sentence.
_ABBREVIATION = re.compile(r"\b(?:e\.g|i\.e|etc|vs|incl|approx|no|dr|mr|ms|mrs|st|u\.s)\.$",
                           re.IGNORECASE)
_SENTENCE_END = re.compile(r"[.!?](?=\s+[A-Z(])")

Opener = Callable[[], Iterable[str]]


def _clean_header(value: object) -> str:
    return " ".join(str(value if value is not None else "").split()).casefold()


def _match_columns(header: list[str], patterns: dict[str, str]) -> dict[str, int]:
    found: dict[str, int] = {}
    for index, cell in enumerate(header):
        name = _clean_header(cell)
        for key, pattern in patterns.items():
            if key not in found and name and re.search(pattern, name):
                found[key] = index
                break
    return found


def _cell(row: list[str], columns: dict[str, int], name: str) -> str:
    index = columns.get(name)
    return " ".join(row[index].split()) if index is not None and index < len(row) else ""


def _table(opener: Opener, patterns: dict[str, str], required: tuple[str, ...]
           ) -> tuple[dict[str, int], list[list[str]]] | str:
    """(columns, data rows) of one CSV, or a sentence saying why it cannot be used."""
    try:
        with opener() as handle:
            rows = [row for row in csv.reader(handle) if any(cell.strip() for cell in row)]
    except (OSError, UnicodeError, csv.Error, KeyError, ValueError) as exc:
        return f"could not be read ({type(exc).__name__})"
    if not rows:
        return "is empty"
    columns = _match_columns(rows[0], patterns)
    missing = [name for name in required if name not in columns]
    if missing:
        headers = ", ".join(_clean_header(cell) for cell in rows[0]) or "none"
        return f"has no {' or '.join(missing)} column (headers found: {headers})"
    return columns, rows[1:]


def _importance(opener: Opener | None) -> dict[tuple[str, str], float]:
    """{(soc, task id): importance} from the ratings file. Empty when it cannot be used."""
    if opener is None:
        return {}
    table = _table(opener, RATING_COLUMNS, ("soc", "task_id", "value"))
    if isinstance(table, str):
        return {}
    columns, rows = table
    ratings: dict[tuple[str, str], float] = {}
    for row in rows:
        scale = _cell(row, columns, "scale").upper()
        scale_name = _cell(row, columns, "scale_name").casefold()
        if scale != "IM" and "importance" not in scale_name:
            continue
        if _cell(row, columns, "suppress").upper() == "Y":
            continue
        try:
            value = float(_cell(row, columns, "value"))
        except ValueError:
            continue
        ratings[(_cell(row, columns, "soc"), _cell(row, columns, "task_id"))] = value
    return ratings


def load_tasks(db: sqlite3.Connection, openers: dict[str, Opener], known: set[str]
               ) -> tuple[int, str | None]:
    """Fill ``tasks`` from the O*NET task files. Returns (rows loaded, warning or None)."""
    db.executescript(TASKS_SCHEMA)
    if STATEMENT_FILE not in openers:
        return 0, (f"{STATEMENT_FILE} is not in the O*NET download, so \"A typical week "
                   "includes\" will be hidden. Everything else is unaffected.")
    table = _table(openers[STATEMENT_FILE], STATEMENT_COLUMNS, ("soc", "task"))
    if isinstance(table, str):
        return 0, (f"{STATEMENT_FILE} {table}, so \"A typical week includes\" will be hidden. "
                   "Everything else is unaffected.")
    columns, rows = table
    ratings = _importance(openers.get(RATING_FILE)) if "task_id" in columns else {}
    loaded = []
    seen: set[tuple[str, str]] = set()
    for position, row in enumerate(rows):
        soc = _cell(row, columns, "soc")
        task = _cell(row, columns, "task")
        if soc not in known or not task or len(task) > MAX_TASK:
            continue
        key = (soc, task.casefold())
        if key in seen:
            continue
        seen.add(key)
        task_id = _cell(row, columns, "task_id") or None
        kind = _cell(row, columns, "type").casefold()
        core = 1 if kind.startswith("core") else 0 if kind.startswith("supp") else None
        loaded.append((soc, task_id, task, core, ratings.get((soc, task_id or "")), position))
    db.executemany("INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?)", loaded)
    if not loaded:
        return 0, (f"{STATEMENT_FILE} held no task for any occupation in this build, so \"A "
                   "typical week includes\" will be hidden.")
    return len(loaded), None


def one_sentence(text: str, limit: int = 200) -> str:
    """The first sentence of a task statement, trimmed to ``limit`` characters."""
    text = " ".join(text.split())
    start = 0
    while True:
        match = _SENTENCE_END.search(text, start)
        if match is None:
            break
        if not _ABBREVIATION.search(text[:match.end()]):
            text = text[:match.end()]
            break
        start = match.end()
    if len(text) <= limit:
        return text
    return text[:limit - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"
