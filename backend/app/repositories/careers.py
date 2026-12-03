"""Read-only queries over the career database built by scripts/build_career_db.py."""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from app.careers.families import CATEGORY_SOC_PREFIXES, FIELD_SOC_PREFIXES
from app.careers.outlook import OutlookRow
from app.careers.tasks import one_sentence
from app.schemas.career import (
    REQUIRED_IMPORTANCE,
    DataSource,
    JobZone,
    MarketSummary,
    OccupationDetail,
    OccupationSummary,
    PostingSummary,
    PreferredSkill,
    RelatedOccupation,
    SalaryRange,
    SkillRating,
    SoftwareSkill,
)

# A base occupation: an O*NET-SOC code ending ".00". Codes ending ".01" and up are O*NET's
# detailed sub-occupations, which BLS does not publish figures for.
BASE_SOC = "o.soc LIKE '%.00'"

POSTING_COLUMNS = (
    "job_id, soc, title, company, location, experience_level, work_type, salary_annual, "
    "listed_date, url, snippet"
)


def _posting(row: sqlite3.Row, score: float | None = None) -> PostingSummary:
    # sqlite3.Row iterates values, so .keys() is needed here.
    return PostingSummary(**{key: row[key] for key in row.keys()}, score=score)  # noqa: SIM118


class CareerDataUnavailable(RuntimeError):
    """The career database has not been built yet."""


@dataclass(frozen=True)
class OccupationFacts:
    """What a destination card needs for one occupation, in one query."""

    soc: str
    title: str
    description: str
    job_zone: int | None = None
    outlook: OutlookRow | None = None
    # (p25, median, p75) of posted salaries, when postings are built and at least 3 list pay.
    postings_pay: tuple[float, float, float] | None = None


def _like_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


_WORD = re.compile(r"[^\W_]+")
SHORT_WORD = 3  # "RN", "CPA": an abbreviation matches a whole word exactly, never a stem


def title_words(text: str) -> list[str]:
    """The words of a title or a search, lower-cased. Punctuation, %, _ are not words."""
    return _WORD.findall(text.casefold())


def word_forms(word: str) -> set[str]:
    """``word`` with its plain plural and singular ("nurse", "nurses"). Short words
    (abbreviations) only ever match themselves."""
    forms = {word}
    if len(word) <= SHORT_WORD:
        return forms
    forms |= {word + "s", word + "es"}
    if word.endswith("ies"):
        forms.add(word[:-3] + "y")
    if word.endswith("y"):
        forms.add(word[:-1] + "ies")
    if word.endswith("es"):
        forms.add(word[:-2])
    if word.endswith("s"):
        forms.add(word[:-1])
    return {form for form in forms if len(form) > SHORT_WORD or form == word}


@dataclass(frozen=True)
class TitleMatch:
    """One occupation found by a whole-word title search.

    ``kind`` is "exact" (the search is the whole title or a whole alternate title), "title"
    (every word is in the occupation's own title) or "alternate" (every word is in one of
    its alternate titles, named in ``matched_title``).
    """

    soc: str
    title: str
    matched_title: str
    kind: str


class CareerRepository:
    def __init__(self, path: Path) -> None:
        if not path.is_file():
            raise CareerDataUnavailable(str(path))
        self.path = path

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(f"{self.path.resolve().as_uri()}?mode=ro", uri=True)
        db.row_factory = sqlite3.Row
        try:
            yield db
        finally:
            db.close()

    def source(self) -> DataSource:
        with self._connect() as db:
            meta = dict(db.execute("SELECT key, value FROM meta").fetchall())
        return DataSource(
            name=meta["source_name"],
            version=meta["onet_version"],
            license=meta["license"],
            license_url=meta["license_url"],
            attribution=meta["attribution"],
        )

    def search(self, query: str, limit: int = 10) -> list[OccupationSummary]:
        needle = " ".join(query.casefold().split())
        if not needle:
            return []
        escaped = _like_escape(needle)
        with self._connect() as db:
            # Exact > prefix > contains; the occupation's own title beats an alternate.
            # SQLite returns the bare columns from the row holding MIN(rank).
            rows = db.execute(
                """
                SELECT o.soc, o.title, o.job_zone, t.title AS matched,
                       MIN((CASE WHEN t.title_lc = :q THEN 0
                                 WHEN t.title_lc LIKE :prefix ESCAPE '\\' THEN 2
                                 ELSE 4 END)
                           + (t.title != o.title)) AS rank
                FROM job_titles t JOIN occupations o ON o.soc = t.soc
                WHERE t.title_lc LIKE :contains ESCAPE '\\'
                GROUP BY o.soc
                ORDER BY rank, length(matched), o.title
                LIMIT :limit
                """,
                {"q": needle, "prefix": f"{escaped}%", "contains": f"%{escaped}%",
                 "limit": limit},
            ).fetchall()
        return [
            OccupationSummary(soc=r["soc"], title=r["title"], job_zone=r["job_zone"],
                              matched_title=r["matched"])
            for r in rows
        ]

    def search_words(self, query: str, limit: int = 30) -> list[TitleMatch]:
        """Occupations whose title, or an alternate title, holds every word of ``query``.

        Whole words only: "RN" finds the alternate title "RN" and never "Electricians";
        "nurse" finds "Registered Nurses" through its plural. SQL wildcards in the query are
        not words, so they match nothing. The occupation's own title beats an alternate one.
        """
        words = title_words(query)
        if not words:
            return []
        wanted = [word_forms(word) for word in words]
        phrase = " ".join(words)
        # Narrow in SQL on the shortest form of the longest word, then check whole words here.
        longest = max(words, key=len)
        stem = min(word_forms(longest), key=len)
        with self._connect() as db:
            rows = db.execute(
                """
                SELECT o.soc, o.title, t.title AS matched, t.title_lc AS matched_lc
                FROM job_titles t JOIN occupations o ON o.soc = t.soc
                WHERE t.title_lc LIKE :contains ESCAPE '\\'
                """,
                {"contains": f"%{_like_escape(stem)}%"},
            ).fetchall()
        best: dict[str, tuple[tuple, TitleMatch]] = {}
        for row in rows:
            found = title_words(row["matched_lc"])
            if not all(forms & set(found) for forms in wanted):
                continue
            own = row["matched"] == row["title"]
            whole = " ".join(found) == phrase
            kind = "exact" if whole else ("title" if own else "alternate")
            order = ({"exact": 0, "title": 1, "alternate": 2}[kind], not own,
                     len(row["matched"]), row["title"])
            if row["soc"] not in best or order < best[row["soc"]][0]:
                best[row["soc"]] = (order, TitleMatch(
                    soc=row["soc"], title=row["title"], matched_title=row["matched"],
                    kind=kind))
        ranked = sorted(best.values(), key=lambda item: item[0])
        return [match for _, match in ranked[:limit]]

    def explore(self, category: str, limit: int = 25) -> list[OccupationSummary]:
        prefixes = CATEGORY_SOC_PREFIXES[category]
        clause = " OR ".join("soc LIKE ?" for _ in prefixes)
        with self._connect() as db:
            rows = db.execute(
                f"SELECT soc, title, job_zone FROM occupations WHERE {clause} "
                "ORDER BY job_zone IS NULL, job_zone, title LIMIT ?",
                [f"{prefix}%" for prefix in prefixes] + [limit],
            ).fetchall()
        return [
            OccupationSummary(soc=r["soc"], title=r["title"], job_zone=r["job_zone"],
                              matched_title=r["title"])
            for r in rows
        ]

    def occupation(self, soc: str) -> OccupationDetail | None:
        with self._connect() as db:
            row = db.execute("SELECT * FROM occupations WHERE soc = ?", (soc,)).fetchone()
            if row is None:
                return None
            titles = [
                r[0] for r in db.execute(
                    "SELECT title FROM job_titles WHERE soc = ? AND title != ? "
                    "ORDER BY length(title), title LIMIT 15", (soc, row["title"]),
                )
            ]
            zone = None
            if row["job_zone"] is not None:
                ref = db.execute(
                    "SELECT * FROM job_zone_reference WHERE zone = ?", (row["job_zone"],)
                ).fetchone()
                zone = JobZone(
                    zone=row["job_zone"],
                    name=ref["name"] if ref else None,
                    education=ref["education"] if ref else None,
                    experience=ref["experience"] if ref else None,
                    training=ref["training"] if ref else None,
                )

            def ratings(kind: str, limit: int) -> list[SkillRating]:
                rows = db.execute(
                    "SELECT * FROM skill_ratings WHERE soc = ? AND kind = ? "
                    "ORDER BY importance IS NULL, importance DESC, name LIMIT ?",
                    (soc, kind, limit),
                ).fetchall()
                return [
                    SkillRating(
                        element_id=r["element_id"], name=r["name"],
                        importance=r["importance"], level=r["level"],
                        required=(r["importance"] or 0) >= REQUIRED_IMPORTANCE,
                    )
                    for r in rows
                ]

            software = [
                SoftwareSkill(name=r["name"], category=r["category"],
                              hot_technology=bool(r["hot"]), in_demand=bool(r["in_demand"]))
                for r in db.execute(
                    "SELECT * FROM software WHERE soc = ? "
                    "ORDER BY in_demand DESC, hot DESC, name LIMIT 25", (soc,),
                )
            ]
            related = [
                RelatedOccupation(soc=r["related_soc"], title=r["title"], tier=r["tier"])
                for r in db.execute(
                    "SELECT r.related_soc, r.tier, o.title FROM related r "
                    "JOIN occupations o ON o.soc = r.related_soc WHERE r.soc = ? "
                    "ORDER BY r.rank LIMIT 10", (soc,),
                )
            ]
            detail = OccupationDetail(
                soc=row["soc"], title=row["title"], description=row["description"],
                alternate_titles=titles, job_zone=zone,
                essential_skills=ratings("essential", 25),
                transferable_skills=ratings("transferable", 25),
                knowledge=ratings("knowledge", 10),
                software=software, related=related, source=self.source(),
                market=self._market(db, soc),
            )
        return detail

    def has_postings(self, db: sqlite3.Connection | None = None) -> bool:
        def check(conn: sqlite3.Connection) -> bool:
            return conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='postings'"
            ).fetchone() is not None
        if db is not None:
            return check(db)
        with self._connect() as conn:
            return check(conn)

    def postings_source(self) -> DataSource | None:
        with self._connect() as db:
            meta = dict(db.execute("SELECT key, value FROM meta").fetchall())
        if "postings_source" not in meta:
            return None
        return DataSource(
            name=meta["postings_source"], version=meta.get("postings_built_at", ""),
            license=meta["postings_license"], license_url=meta["postings_license_url"],
            attribution=meta["postings_attribution"],
        )

    def _market(self, db: sqlite3.Connection, soc: str) -> MarketSummary | None:
        if not self.has_postings(db):
            return None
        row = db.execute("SELECT * FROM occupation_market WHERE soc = ?", (soc,)).fetchone()
        source = self.postings_source()
        if row is None or source is None:
            return None
        salary = None
        if row["salary_median"] is not None:
            salary = SalaryRange(postings_with_salary=row["salary_n"], p25=row["salary_p25"],
                                 median=row["salary_median"], p75=row["salary_p75"])
        preferred = [
            PreferredSkill(name=r["name"], share=r["share"], in_onet=bool(r["in_onet"]))
            for r in db.execute(
                "SELECT * FROM occupation_preferred WHERE soc = ? ORDER BY share DESC, name "
                "LIMIT 12", (soc,))
        ]
        samples = [
            _posting(r) for r in db.execute(
                f"SELECT {POSTING_COLUMNS} FROM postings WHERE soc = ? "
                "ORDER BY salary_annual IS NULL, listed_date DESC, match_score DESC LIMIT 3",
                (soc,))
        ]
        return MarketSummary(postings=row["postings"], salary=salary,
                             preferred_skills=preferred, sample_postings=samples, source=source)

    def postings_by_ids(self, job_ids: list[str]) -> dict[str, PostingSummary]:
        if not job_ids:
            return {}
        with self._connect() as db:
            marks = ",".join("?" for _ in job_ids)
            rows = db.execute(
                f"SELECT {POSTING_COLUMNS} FROM postings WHERE job_id IN ({marks})", job_ids)
            return {r["job_id"]: _posting(r) for r in rows}

    def postings_by_title(self, query: str, soc: str | None, limit: int) -> list[PostingSummary]:
        if not self.has_postings():
            return []
        words = [w for w in query.casefold().split() if len(w) > 2][:6]
        clauses, params = [], []
        for word in words:
            clauses.append("lower(title) LIKE ? ESCAPE '\\'")
            params.append(f"%{_like_escape(word)}%")
        if soc:
            clauses.append("soc = ?")
            params.append(soc)
        where = " AND ".join(clauses) or "1"
        with self._connect() as db:
            rows = db.execute(
                f"SELECT {POSTING_COLUMNS} FROM postings WHERE {where} "
                "ORDER BY listed_date DESC LIMIT ?", [*params, limit])
            return [_posting(r) for r in rows]

    def occupation_title(self, soc: str) -> str | None:
        with self._connect() as db:
            row = db.execute("SELECT title FROM occupations WHERE soc = ?", (soc,)).fetchone()
        return row[0] if row else None

    def software_vocabulary(self) -> list[str]:
        """Software names worth recognizing in resumes: hot or used by 3+ occupations."""
        with self._connect() as db:
            return [
                r[0] for r in db.execute(
                    "SELECT name FROM software GROUP BY name "
                    "HAVING MAX(hot) = 1 OR COUNT(DISTINCT soc) >= 3 ORDER BY name"
                )
            ]

    # --- Pathways: BLS outlook, field browse and related occupations with pay ---

    @staticmethod
    def _has_table(db: sqlite3.Connection, name: str) -> bool:
        return db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
        ).fetchone() is not None

    def has_outlook(self) -> bool:
        with self._connect() as db:
            return self._has_table(db, "occupation_outlook")

    def outlook_source(self) -> DataSource | None:
        with self._connect() as db:
            meta = dict(db.execute("SELECT key, value FROM meta").fetchall())
        if "bls_source" not in meta:
            return None
        return DataSource(
            name=meta["bls_source"], version=meta.get("bls_version", ""),
            license=meta["bls_license"], license_url=meta["bls_license_url"],
            attribution=meta["bls_attribution"],
        )

    def all_occupations(self) -> tuple[int | None, float | None]:
        """(median pay, projected growth %) for all occupations together, when BLS gave them."""
        with self._connect() as db:
            meta = dict(db.execute(
                "SELECT key, value FROM meta WHERE key IN ('bls_all_median', 'bls_all_growth')"
            ).fetchall())
        median = int(meta["bls_all_median"]) if "bls_all_median" in meta else None
        growth = float(meta["bls_all_growth"]) if "bls_all_growth" in meta else None
        return median, growth

    def facts(self, socs: list[str]) -> dict[str, OccupationFacts]:
        """Title, description, job zone, BLS outlook and posted pay for each known code."""
        if not socs:
            return {}
        marks = ",".join("?" for _ in socs)
        with self._connect() as db:
            result = {
                r["soc"]: OccupationFacts(soc=r["soc"], title=r["title"],
                                          description=r["description"], job_zone=r["job_zone"])
                for r in db.execute(
                    f"SELECT soc, title, description, job_zone FROM occupations "
                    f"WHERE soc IN ({marks})", socs)
            }
            outlook: dict[str, OutlookRow] = {}
            if self._has_table(db, "occupation_outlook"):
                for r in db.execute(
                        f"SELECT * FROM occupation_outlook WHERE soc IN ({marks})", socs):
                    outlook[r["soc"]] = OutlookRow(
                        soc6=r["soc6"], title=result[r["soc"]].title,
                        employment=r["employment"], growth_pct=r["growth_pct"],
                        annual_openings=r["annual_openings"], median=r["median"], p10=r["p10"],
                        p25=r["p25"], p75=r["p75"], p90=r["p90"],
                        top_coded=bool(r["top_coded"]), education=r["education"],
                        experience=r["experience"], training=r["training"],
                        wage_year=r["wage_year"],
                    )
            posted: dict[str, tuple[float, float, float]] = {}
            if self._has_table(db, "occupation_market"):
                for r in db.execute(
                        f"SELECT soc, salary_p25, salary_median, salary_p75 FROM "
                        f"occupation_market WHERE salary_median IS NOT NULL AND soc IN ({marks})",
                        socs):
                    posted[r["soc"]] = (r["salary_p25"], r["salary_median"], r["salary_p75"])
        return {
            soc: OccupationFacts(soc=soc, title=fact.title, description=fact.description,
                                 job_zone=fact.job_zone, outlook=outlook.get(soc),
                                 postings_pay=posted.get(soc))
            for soc, fact in result.items()
        }

    def field_socs(self, field: str, limit: int = 60) -> list[str]:
        """A browse field's base occupations, biggest median pay x openings first.

        Only base occupations (codes ending ".00") are listed. O*NET's detailed
        sub-occupations (41-4011.07, Solar Sales Representatives) carry their parent's BLS
        pay and openings, so ranked by those figures they would sit beside, or above, the
        mainstream job they are a small part of. They stay reachable by search.

        Without BLS data there is nothing to rank by, so the order falls back to job zone
        and title, as in ``explore``.
        """
        prefixes = FIELD_SOC_PREFIXES[field]
        clause = "(" + " OR ".join("o.soc LIKE ?" for _ in prefixes) + f") AND {BASE_SOC}"
        params = [f"{prefix}%" for prefix in prefixes] + [limit]
        with self._connect() as db:
            if self._has_table(db, "occupation_outlook"):
                rows = db.execute(
                    f"SELECT o.soc FROM occupations o LEFT JOIN occupation_outlook k "
                    f"ON k.soc = o.soc WHERE {clause} "
                    "ORDER BY (k.median * k.annual_openings) IS NULL, "
                    "k.median * k.annual_openings DESC, o.title LIMIT ?", params).fetchall()
            else:
                rows = db.execute(
                    f"SELECT o.soc FROM occupations o WHERE {clause} "
                    "ORDER BY o.job_zone IS NULL, o.job_zone, o.title LIMIT ?", params
                ).fetchall()
        return [r[0] for r in rows]

    def general_socs(self, limit: int = 200) -> list[str]:
        """Base occupations paying above the all-occupation median, most openings first.

        Sub-occupations are left out for the same reason as in ``field_socs``: their
        figures are their parent's. Uses BLS's own all-occupations median when the CSV has
        it, otherwise the middle of the base occupations' medians we hold. Empty when BLS
        data is not loaded.
        """
        with self._connect() as db:
            if not self._has_table(db, "occupation_outlook"):
                return []
            floor = db.execute("SELECT value FROM meta WHERE key = 'bls_all_median'").fetchone()
            if floor is not None:
                threshold = float(floor[0])
            else:
                # Base occupations only, so a parent's pay is not counted once per child.
                medians = [r[0] for r in db.execute(
                    "SELECT median FROM occupation_outlook WHERE median IS NOT NULL "
                    "AND soc LIKE '%.00' ORDER BY median")]
                if not medians:
                    return []
                threshold = float(medians[len(medians) // 2])
            rows = db.execute(
                "SELECT k.soc FROM occupation_outlook k JOIN occupations o ON o.soc = k.soc "
                f"WHERE k.median > ? AND k.annual_openings IS NOT NULL AND {BASE_SOC} "
                "ORDER BY k.annual_openings DESC, o.title LIMIT ?", (threshold, limit)
            ).fetchall()
        return [r[0] for r in rows]

    def by_job_zone(self, max_zone: int, limit: int) -> list[str]:
        """Fallback list when there is no BLS data: occupations up to a job zone, by title."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT soc FROM occupations WHERE job_zone IS NOT NULL AND job_zone <= ? "
                "ORDER BY title LIMIT ?", (max_zone, limit)).fetchall()
        return [r[0] for r in rows]

    def tasks(self, soc: str, limit: int = 5) -> list[str]:
        """The occupation's most important O*NET tasks, one sentence each.

        By importance rating when the ratings file was loaded; otherwise core tasks first,
        in file order. Empty when the task files were not in the build (an older careers.db
        has no ``tasks`` table at all).
        """
        with self._connect() as db:
            if not self._has_table(db, "tasks"):
                return []
            rows = db.execute(
                "SELECT task FROM tasks WHERE soc = ? "
                "ORDER BY importance IS NULL, importance DESC, COALESCE(core, 1) DESC, "
                "position LIMIT ?", (soc, limit)).fetchall()
        return [one_sentence(row[0]) for row in rows]

    def related_socs(self, soc: str, limit: int = 20) -> list[str]:
        """O*NET related occupations, closest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT r.related_soc FROM related r JOIN occupations o ON o.soc = r.related_soc "
                "WHERE r.soc = ? ORDER BY r.rank LIMIT ?", (soc, limit)).fetchall()
        return [r[0] for r in rows]

    def related_with_pay(self, soc: str, min_median: int, limit: int = 3) -> list[str]:
        """Related base occupations whose BLS median pay is at least ``min_median``.

        A sub-occupation's median is its parent's, so it cannot be offered as "pays more".
        """
        with self._connect() as db:
            if not self._has_table(db, "occupation_outlook"):
                return []
            rows = db.execute(
                "SELECT r.related_soc FROM related r "
                "JOIN occupation_outlook k ON k.soc = r.related_soc "
                "WHERE r.soc = ? AND k.median >= ? AND r.related_soc LIKE '%.00' "
                "ORDER BY r.rank LIMIT ?",
                (soc, min_median, limit)).fetchall()
        return [r[0] for r in rows]
