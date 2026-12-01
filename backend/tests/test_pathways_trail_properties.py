"""Property sweep of the trail engine: the whole input space, checked for consistency.

The first stress test (docs/testing/stress-test-1.md, M1 to M8) found no crashes in 82,880
combinations but three kinds of wrong content: text that contradicted the numbers beside
it, professional programs priced from $0, and a "first paycheck" that ignored paid
residency. These tests sweep the same space (every override and the generic templates, every
education level, 0 to 8 completed years, every BLS training type, both living settings and
a custom tuition) and assert the invariants that make those findings impossible.
"""

from __future__ import annotations

import itertools
import re

import pytest

from app.pathways.trails import (
    MY_SCHOOL,
    PROGRAM_BUCKETS,
    STUDY_OPTIONS,
    UNDERGRADUATE_BUCKETS,
    build_drafts,
    easiest,
    load_costs,
    load_overrides,
)
from app.schemas.pathways import Trail

# Large sweeps: CI runs them without coverage tracing, which would slow them tenfold.
pytestmark = pytest.mark.sweep

LEVELS = ("none", "high_school", "certificate", "some_college", "associate", "bachelors",
          "masters", "doctoral_professional")
TRAININGS = ("", "None", "Short-term on-the-job training", "Moderate-term on-the-job training",
             "Long-term on-the-job training", "Apprenticeship", "Internship/residency")
YEARS = (None, 0, 1, 2, 3, 4, 5, 6, 7, 8)
CUSTOM = 9000

# Words that claim a trail reaches the paycheck before, or after, the others. They may only
# appear on a trail whose numbers make them true.
FAST = re.compile(r"\b(sooner|soonest|fastest|faster|quickest|quicker|shortest|shorter|"
                  r"earliest|earlier)\b", re.IGNORECASE)
SLOW = re.compile(r"\b(later|latest|longest|longer|slowest|slower|"
                  r"more years (?:before|until|of living))\b", re.IGNORECASE)
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
                "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12}
_NUM = r"(\d+(?:\.\d+)?|" + "|".join(NUMBER_WORDS) + r")"
# "4 years", "2 to 3.25 more years", "four-year", "9 to 11 more months", "6 months to 1 year".
DURATION = re.compile(
    _NUM + r"(?:\s+to\s+" + _NUM + r")?[\s-]+(?:more\s+)?(year|month)s?\b", re.IGNORECASE)


def _value(token: str) -> float:
    return float(NUMBER_WORDS.get(token.casefold(), token))


def durations(text: str) -> list[tuple[float, str]]:
    """Every length of time stated in ``text`` as (number, "year" or "month")."""
    found = []
    for match in DURATION.finditer(text):
        unit = match.group(3).casefold()
        found.append((_value(match.group(1)), unit))
        if match.group(2):
            found.append((_value(match.group(2)), unit))
    return found


def said(value: float) -> set[tuple[float, str]]:
    """The ways the engine may print ``value`` years."""
    if 0 < value < 1:
        return {(float(max(1, round(value * 12))), "month")}
    return {(float(value), "year")}


def text_of(trail: Trail) -> str:
    return " | ".join([trail.name, trail.tagline, trail.workload, trail.best_for,
                       *trail.pros, *trail.cons])


def middle(trail: Trail) -> float:
    return (trail.years_to_start.low + trail.years_to_start.high) / 2


def tuition(trail: Trail, study: str) -> float:
    cost = next(row for row in trail.costs if row.study == study)
    return (cost.tuition.low + cost.tuition.high) / 2


def check(drafts, living: str, custom: int | None) -> None:
    costs = load_costs()
    trails = [draft.trail() for draft in drafts]
    assert trails, "no trails"
    ids = [trail.id for trail in trails]
    assert ids == [rating for rating in ("green", "blue", "black") if rating in ids]
    assert len({trail.name for trail in trails}) == len(trails), "two trails share a name"

    # --- effort_rank: dense from 1, follows the working effort score, drives "easiest" ---
    ranks = sorted({trail.effort_rank for trail in trails})
    assert ranks == list(range(1, len(ranks) + 1))
    for a, b in itertools.combinations(drafts, 2):
        if a.effort < b.effort - 0.05:
            assert a.effort_rank < b.effort_rank
        if a.effort_rank < b.effort_rank:
            assert a.effort < b.effort
    assert easiest(trails).effort_rank == 1

    low_start = min(trail.years_to_start.low for trail in trails)
    high_start = max(trail.years_to_start.high for trail in trails)
    for draft, trail in zip(drafts, trails):
        specs = draft.stage_specs
        stages = trail.stages
        assert stages and len(stages) == len(specs)
        for stage in stages:
            assert stage.label.strip()
            assert 0 <= stage.years.low <= stage.years.high
            if stage.kind == "school":
                assert stage.years.high >= 0.2, f"empty school stage: {stage.label}"
        school_low = round(sum(s.years.low for s in stages if s.kind == "school"), 2)
        school_high = round(sum(s.years.high for s in stages if s.kind == "school"), 2)
        total_low = round(sum(s.years.low for s in stages), 2)
        total_high = round(sum(s.years.high for s in stages), 2)

        # --- years_to_start is the time to the first paid work in the field (M4) ---
        start, full = trail.years_to_start, trail.years_to_full_pay
        assert start.low <= start.high <= total_high + 1e-6
        paid_training = next((i for i, s in enumerate(stages)
                              if s.kind == "training" and s.paid), None)
        if paid_training is not None:
            before = round(sum(s.years.high for s in stages[:paid_training]), 2)
            assert start.high <= before + 1e-6, "paid training counted before the first paycheck"
        if not any(spec.get("in_field") for spec in specs):
            assert (start.low, start.high) == (total_low, total_high)
        reduced = [i for i, spec in enumerate(specs) if spec.get("reduced_pay")]
        if reduced:
            assert full is not None, "trainee pay with no years_to_full_pay"
            assert full.low >= start.low and full.high > start.high
            assert full.high <= total_high + 1e-6
        else:
            assert full is None

        # --- an application stage wherever there is an application cycle (M5) ---
        if any(spec.get("cost") in PROGRAM_BUCKETS for spec in specs):
            assert any(stage.kind == "application" for stage in stages), trail.name

        # --- costs (M6, M7, M8) ---
        rows = {cost.study: cost for cost in trail.costs}
        expected = [*STUDY_OPTIONS, *([MY_SCHOOL] if custom is not None else [])]
        assert [cost.study for cost in trail.costs] == expected
        has_school = any(spec.get("cost") for spec in specs)
        undergrad_left = any(spec.get("cost") == "undergrad" and spec["fte"][1] > 0
                             for spec in specs)
        counts_living = any(spec.get("living", spec["kind"] == "school" and not spec["paid"])
                            and spec["years"][1] > 0 for spec in specs)
        for study, cost in rows.items():
            assert cost.tuition.low <= cost.tuition.high
            assert cost.living.low <= cost.living.high
            assert cost.label and (cost.note or "").strip()
            if has_school and study != MY_SCHOOL:
                assert cost.tuition.low > 0, f"{trail.name}: tuition priced from $0"
            if not has_school:
                assert cost.tuition.high == 0 and cost.living.high == 0
            # Living costs follow the living switch and nothing else.
            if living == "home":
                assert not cost.living_counted and cost.living.high == 0
                if has_school:
                    assert "Living at home" in cost.note
            else:
                assert cost.living_counted == (cost.living.high > 0) == counts_living
                if has_school and not cost.living_counted:
                    assert "not counted" in cost.note
            assert cost.living == rows["public_in_state"].living
        programs = [spec for spec in specs if spec.get("cost") in PROGRAM_BUCKETS]
        if programs:
            # Professional, doctoral and master's programs are a labelled, non-zero range.
            floor = sum(spec["fte"][0] * costs["estimates_per_year"][spec["cost"]]["low"]
                        for spec in programs)
            for cost in trail.costs:
                assert cost.estimate and cost.tuition.high > cost.tuition.low
                assert cost.tuition.low >= floor - 10 > 0
                assert "rough ranges" in cost.note
        standard = [rows[study].tuition for study in STUDY_OPTIONS]
        assert rows["community_college_start"].tuition.high <= rows["public_in_state"].tuition.high
        if undergrad_left:
            # Where you study must change the price while undergraduate years remain.
            assert rows["public_in_state"].tuition.high < rows["public_out_of_state"].tuition.high
            assert rows["public_out_of_state"].tuition.high < rows["private_nonprofit"].tuition.high
            assert all("does not change this total" not in rows[s].note for s in STUDY_OPTIONS)
        else:
            # Otherwise the four options must agree, and each row must say why.
            assert all(money == standard[0] for money in standard)
            two_year = any(spec.get("cost") == "two_year" and spec["fte"][1] > 0
                           for spec in specs)
            for study in STUDY_OPTIONS:
                if two_year:
                    assert "under every option" in rows[study].note
                    assert "does not change this total" not in rows[study].note
                elif has_school:
                    assert "does not change this total" in rows[study].note
        if custom is not None:
            mine = rows[MY_SCHOOL]
            own = [spec for spec in specs if spec.get("cost") in UNDERGRADUATE_BUCKETS]
            rest = [spec for spec in specs if spec.get("cost") in PROGRAM_BUCKETS
                    or spec.get("cost") == "certificate"]
            for end, attr in ((0, "low"), (1, "high")):
                want = sum(spec["fte"][end] * custom for spec in own) + sum(
                    spec["fte"][end] * costs["estimates_per_year"][spec["cost"]][attr]
                    for spec in rest)
                assert abs(getattr(mine.tuition, attr) - want) <= 10
            assert "you entered" in mine.label
            if has_school:
                assert ("you entered" in mine.note) == any(s["fte"][1] > 0 for s in own)

        # --- text against numbers (M1, M3) ---
        for field in (trail.name, trail.tagline, trail.workload, trail.best_for):
            assert field.strip()
        assert trail.pros and trail.cons
        lines = [*trail.pros, *trail.cons]
        assert all(line.strip() for line in lines) and len(set(lines)) == len(lines)
        text = text_of(trail)
        others = [other for other in trails if other is not trail]
        if FAST.search(text):
            assert others and trail.years_to_start.low == low_start, text
            assert all(middle(trail) < middle(other) for other in others), text
        if SLOW.search(text):
            assert others and trail.years_to_start.high == high_start, text
            assert all(middle(trail) > middle(other) for other in others), text
        if "of these trails" in text:
            assert others
        if re.search(r"lowest tuition", text, re.IGNORECASE):
            assert all(tuition(trail, s) < tuition(o, s) for o in others for s in STUDY_OPTIONS)
        if re.search(r"highest tuition", text, re.IGNORECASE):
            assert all(tuition(trail, s) > tuition(o, s) for o in others for s in STUDY_OPTIONS)
        if re.search(r"\bno (further )?tuition\b", text, re.IGNORECASE):
            assert all(cost.tuition.high == 0 for cost in trail.costs), text
        if re.search(r"least demanding", text, re.IGNORECASE):
            assert all(trail.effort_rank < other.effort_rank for other in others)
        if re.search(r"most demanding", text, re.IGNORECASE):
            assert all(trail.effort_rank > other.effort_rank for other in others)
        # Every length of time in the name must be the school that is left; anywhere else in
        # the trail's text it must be one of the trail's own figures.
        school = said(school_low) | said(school_high)
        for stated in durations(trail.name):
            assert stated in school, f"name {trail.name!r} states {stated}, school left {school}"
        allowed = school | said(start.low) | said(start.high)
        if full is not None:
            allowed |= said(full.low) | said(full.high)
        # A "left for you" tagline quotes stage labels, and some labels state a length.
        allowed |= {stated for stage in stages for stated in durations(stage.label)}
        said_anywhere = " | ".join([trail.name, trail.tagline, trail.best_for, *lines])
        for stated in durations(said_anywhere):
            assert stated in allowed, f"{trail.name!r} states {stated}: {said_anywhere}"
        # The workload line only describes loads that are still ahead.
        if not any(stage.kind in ("school", "training") for stage in stages):
            assert "credits a term" not in trail.workload
        if not undergrad_left:
            assert "credits a term" not in trail.workload, trail.workload


def space():
    overrides = load_overrides()
    for code in [None, *overrides]:
        yield code, overrides.get(code) if code else None


@pytest.mark.parametrize("code,override", list(space()), ids=lambda v: v if isinstance(v, str)
                         else ("generic" if v is None else ""))
def test_every_combination_is_consistent(code, override) -> None:
    for level, completed, training in itertools.product(LEVELS, YEARS, TRAININGS):
        stage = "graduate_or_professional" if completed is None else "college"
        variants = [("campus", None)]
        if training in ("", "Apprenticeship"):
            variants += [("home", None), ("campus", CUSTOM), ("home", 0)]
        for living, custom in variants:
            drafts = build_drafts(level, training, stage, completed, override, living, custom)
            try:
                check(drafts, living, custom)
            except AssertionError as error:
                raise AssertionError(
                    f"{code} level={level} completed={completed} training={training!r} "
                    f"living={living} custom={custom}: {error}") from error


def test_the_duration_reader_understands_the_engines_wording() -> None:
    assert durations("About 2 more years, full-time") == [(2.0, "year")]
    assert durations("A four-year nursing degree.") == [(4.0, "year")]
    assert durations("Accelerated, about 3 to 3.5 years") == [(3.0, "year"), (3.5, "year")]
    assert durations("About 9 to 11 more months of school.") == [(9.0, "month"), (11.0, "month")]
    assert durations("6 months to 1 year") == [(6.0, "month"), (1.0, "year")]
    assert durations("Seven years of school in a row") == [(7.0, "year")]
    assert durations("about 15 credits a term") == []
    assert said(0.88) == {(11.0, "month")} and said(2.5) == {(2.5, "year")}
    assert FAST.search("A first nursing paycheck sooner") and SLOW.search("The longest route")
    assert SLOW.search("More years before the first nursing paycheck")
    assert not SLOW.search("About 2 more years, full-time")
    assert not FAST.search("A place is settled early") and not SLOW.search("a long program")
