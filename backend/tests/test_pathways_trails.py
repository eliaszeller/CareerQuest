"""Trail engine: generic templates, overrides, completed years, costs and the trail map."""

import csv
from pathlib import Path

import pytest

from app.careers.build import build_career_db
from app.pathways.plan import trail_plan
from app.pathways.trails import (
    STATE_RULE,
    STUDY_OPTIONS,
    build_trails,
    generic_specs,
    load_costs,
    load_overrides,
    override_for,
)
from app.repositories.careers import CareerRepository
from app.schemas.pathways import Trail
from tests.conftest import BLS_FIXTURE, ONET_FIXTURE

LEVELS = ("none", "high_school", "certificate", "some_college", "associate", "bachelors",
          "masters", "doctoral_professional")
TRAININGS = ("", "None", "Short-term on-the-job training", "Moderate-term on-the-job training",
             "Long-term on-the-job training", "Apprenticeship", "Internship/residency")


def by_id(trails: list[Trail]) -> dict[str, Trail]:
    return {trail.id: trail for trail in trails}


def cost(trail: Trail, study: str):
    return next(c for c in trail.costs if c.study == study)


def labels(trail: Trail, kind: str) -> list[str]:
    return [stage.label for stage in trail.stages if stage.kind == kind]


def golden(soc: str, level: str, training: str = "", completed: int = 0,
           life_stage: str = "college") -> dict[str, Trail]:
    override = override_for(soc)
    assert override is not None, f"no override for {soc}"
    return by_id(build_trails(level, training, life_stage, completed, override))


# --- invariants over every template and override ---------------------------------------


@pytest.mark.parametrize("level", LEVELS)
def test_every_generic_combination_returns_valid_unique_trails(level: str) -> None:
    for training in TRAININGS:
        for stage in ("high_school", "college", "graduate_or_professional", "workforce"):
            for completed in (None, 0, 1, 2, 3, 4, 6, 8):
                trails = build_trails(level, training, stage, completed)
                assert trails, (level, training, stage, completed)
                ids = [trail.id for trail in trails]
                assert ids == [i for i in ("green", "blue", "black") if i in ids]
                signatures = [tuple((s.kind, s.label, s.years.low, s.years.high)
                                    for s in trail.stages) for trail in trails]
                assert len(set(signatures)) == len(signatures), "duplicate trails"
                for trail in trails:
                    assert trail.id == trail.rating and trail.generic
                    assert trail.stages and trail.name and trail.pros and trail.cons
                    assert trail.years_to_start.low <= trail.years_to_start.high
                    assert [c.study for c in trail.costs] == list(STUDY_OPTIONS)
                    for row in trail.costs:
                        assert 0 <= row.tuition.low <= row.tuition.high
                        assert 0 <= row.living.low <= row.living.high
                    for stage_ in trail.stages:
                        assert 0 <= stage_.years.low <= stage_.years.high


def test_every_override_builds_and_licence_stages_carry_the_state_line() -> None:
    overrides = load_overrides()
    assert len(overrides) >= 15
    for code, entry in overrides.items():
        assert code[2] == "-" and len(code) == 7
        for completed in (0, 2, 4, 8):
            trails = build_trails("bachelors", "", "college", completed, entry)
            assert trails, code
            for trail in trails:
                assert not trail.generic
                for stage in trail.stages:
                    if stage.kind == "licence":
                        assert STATE_RULE in (stage.note or ""), (code, stage.label)
        # In the file itself: every licence stage, and every exam a state board controls.
        specs = entry.get("trails", []) and [s for t in entry["trails"] for s in t["stages"]]
        for spec in list(specs) + entry.get("append_stages", []):
            if spec["kind"] == "licence":
                assert spec.get("state_rules") is True, (code, spec["label"])


def test_template_table_matches_the_design() -> None:
    assert [t["rating"] for t in generic_specs("high_school")] == ["green", "blue"]
    assert [t["rating"] for t in generic_specs("high_school", "Apprenticeship")] == [
        "green", "blue", "black"]
    assert [t["rating"] for t in generic_specs("certificate")] == ["green", "blue"]
    for level in ("associate", "bachelors", "masters", "doctoral_professional"):
        assert [t["rating"] for t in generic_specs(level)] == ["green", "blue", "black"]


# --- generic behaviour -------------------------------------------------------------------


def test_bachelors_paces_and_prices() -> None:
    trails = by_id(build_trails("bachelors", "", "high_school", 0))
    prices = load_costs()["tuition_per_year"]
    board = load_costs()["room_and_board_per_year"]
    assert (trails["green"].years_to_start.low, trails["blue"].years_to_start.low) == (5, 4)
    assert (trails["black"].years_to_start.low, trails["black"].years_to_start.high) == (3, 3.5)
    blue = trails["blue"]
    assert cost(blue, "public_in_state").tuition.low == 4 * prices["public_in_state"] == 47800
    assert cost(blue, "public_out_of_state").tuition.low == 4 * 31880
    assert cost(blue, "private_nonprofit").tuition.low == 4 * 45000
    # Two years at community college prices, then two at the in-state public price.
    start = cost(blue, "community_college_start")
    assert start.tuition.low == 2 * 4150 + 2 * 11950
    assert start.living.low == 2 * board  # community college years are not counted
    assert "not counted" in start.note
    # A lighter load costs the same tuition but a year more of living costs.
    green = cost(trails["green"], "public_in_state")
    assert green.tuition == cost(blue, "public_in_state").tuition
    assert green.living.low == 5 * board > cost(blue, "public_in_state").living.low
    assert any("living costs" in con for con in trails["green"].cons)
    assert not cost(blue, "public_in_state").estimate
    assert "before financial aid" in cost(blue, "public_in_state").note


def test_completed_years_are_subtracted_from_undergraduate_stages() -> None:
    trails = by_id(build_trails("bachelors", "", "college", 2))
    assert trails["blue"].stages[0].years.low == 2
    assert trails["green"].stages[0].years.low == 2.5
    assert (trails["black"].stages[0].years.low, trails["black"].stages[0].years.high) == (
        1.5, 1.75)
    assert cost(trails["blue"], "public_in_state").tuition.low == 2 * 11950
    # The community college years are already behind them, so there is nothing left to save.
    assert cost(trails["blue"], "community_college_start").tuition.low == 2 * 11950

    one = by_id(build_trails("bachelors", "", "college", 1))["blue"]
    assert cost(one, "community_college_start").tuition.low == 4150 + 2 * 11950


def test_graduate_stage_student_on_a_bachelors_job_still_gets_a_trail() -> None:
    for kwargs in ({"life_stage": "graduate_or_professional"},
                   {"life_stage": "workforce", "college_years_completed": 4},
                   {"life_stage": "college", "college_years_completed": 8}):
        trails = build_trails("bachelors", "", **kwargs)
        assert [trail.id for trail in trails] == ["blue"]  # three identical trails collapse
        trail = trails[0]
        assert len(trail.stages) == 1 and trail.stages[0].kind == "work"
        assert "already" in trail.name
        assert cost(trail, "private_nonprofit").tuition.high == 0


def test_masters_for_a_bachelors_holder_skips_the_bachelors_and_the_combined_program() -> None:
    trails = by_id(build_trails("masters", "", "graduate_or_professional"))
    assert set(trails) == {"green", "blue"}  # 4+1 cannot be joined after the degree
    assert [stage.kind for stage in trails["blue"].stages] == ["school"]
    assert (trails["blue"].years_to_start.low, trails["blue"].years_to_start.high) == (1, 2)
    row = cost(trails["blue"], "public_in_state")
    assert row.estimate and row.tuition.low < row.tuition.high
    assert "not published averages" in row.note
    assert set(by_id(build_trails("masters", "", "college", 0))) == {"green", "blue", "black"}


def test_high_school_jobs_use_bls_training_and_offer_apprenticeship_as_black() -> None:
    trails = by_id(build_trails("high_school", "Moderate-term on-the-job training"))
    assert set(trails) == {"green", "blue"}
    assert trails["green"].stages[-1].paid and trails["green"].stages[-1].kind == "training"
    assert trails["green"].years_to_start.high == 0.25
    assert cost(trails["green"], "public_in_state").tuition.high == 0
    assert cost(trails["blue"], "public_in_state").estimate

    black = by_id(build_trails("high_school", "Apprenticeship"))["black"]
    assert black.stages[-1].paid and "apprenticeship" in black.stages[-1].label.casefold()
    assert black.years_to_start.high == 0.5


# --- golden cases --------------------------------------------------------------------------


def test_registered_nurse_routes() -> None:
    trails = golden("29-1141.00", "bachelors")
    assert set(trails) == {"green", "blue"}  # accelerated BSN needs a prior degree
    assert "Associate degree in nursing (ADN) program" in labels(trails["green"], "school")
    assert labels(trails["blue"], "school") == ["Bachelor of Science in Nursing (BSN)"]
    for trail in trails.values():
        assert labels(trail, "exam") == ["NCLEX-RN licensing exam"]
        assert labels(trail, "licence") == ["State registered nurse licence"]
        licence = next(s for s in trail.stages if s.kind == "licence")
        assert STATE_RULE in licence.note
        assert not trail.generic
    assert any("competitive" in (s.note or "") for s in trails["green"].stages)
    assert trails["green"].years_to_start.low < trails["blue"].years_to_start.low
    # Priced at the community college rate, not as a university degree.
    assert cost(trails["green"], "public_in_state").tuition.high == round(3 * 4150, -1)

    holder = golden("29-1141.00", "bachelors", completed=4)
    assert set(holder) == {"green", "blue", "black"}
    assert holder["black"].stages[0].label == "Accelerated BSN program"
    assert holder["blue"].stages[0].years.low == 2  # clinical years remain
    # The nursing program itself is never shortened by general college credit.
    assert holder["green"].stages[1].years.low == 2


def test_electrician_apprenticeship_is_the_paid_blue_route() -> None:
    trails = golden("47-2111.00", "high_school", "Apprenticeship")
    assert set(trails) == {"green", "blue"}
    blue = trails["blue"]
    apprenticeship = next(s for s in blue.stages if "apprenticeship:" in s.label)
    assert apprenticeship.kind == "training" and apprenticeship.paid
    assert (apprenticeship.years.low, apprenticeship.years.high) == (4, 5)
    assert blue.years_to_start.high == 0.5  # paid from the start, after applying
    assert labels(blue, "licence") == ["Journeyman electrician exam and licence"]
    assert STATE_RULE in blue.stages[-1].note
    assert all(c.tuition.high == 0 for c in blue.costs)
    assert not any(stage.kind == "school" for stage in blue.stages)
    assert trails["green"].stages[0].kind == "school"
    assert trails["green"].years_to_start.high > blue.years_to_start.high
    # Plumbers share the pattern.
    plumber = golden("47-2152.00", "high_school", "Apprenticeship")["blue"]
    assert any(s.paid and (s.years.low, s.years.high) == (4, 5) for s in plumber.stages)


def test_lawyer_route_has_lsat_law_school_and_bar() -> None:
    trails = golden("23-1011.00", "doctoral_professional")
    assert set(trails) == {"green", "blue", "black"}
    blue = trails["blue"]
    assert labels(blue, "exam") == ["LSAT (law school admission test)", "Bar exam"]
    assert labels(blue, "licence") == ["Admission to the state bar"]
    law_school = next(s for s in blue.stages if "Juris Doctor" in s.label)
    assert (law_school.years.low, law_school.years.high) == (3, 3)
    assert blue.years_to_start.low == 7.25  # four years, three years, then the bar exam
    bar = next(s for s in blue.stages if s.label == "Bar exam")
    assert STATE_RULE in bar.note
    lsat = next(s for s in blue.stages if s.label.startswith("LSAT"))
    assert STATE_RULE not in (lsat.note or "")  # an admission test, not a state rule
    assert cost(blue, "public_in_state").estimate
    assert trails["black"].years_to_start.low == 6.25
    # A 3+3 program cannot start at a community college.
    black = cost(trails["black"], "community_college_start")
    assert black.tuition == cost(trails["black"], "public_in_state").tuition
    assert "cannot be started at a community college" in black.note

    graduate = golden("23-1011.00", "doctoral_professional", completed=4)
    assert set(graduate) == {"green", "blue"}
    assert graduate["blue"].stages[0].kind == "exam"  # bachelor's skipped, law school stays
    assert graduate["blue"].years_to_start.low == 3.25


@pytest.mark.parametrize(("soc", "residency"), [
    ("29-1215.00", (3, 3)), ("29-1216.00", (3, 3)), ("29-1221.00", (3, 3)),
    ("29-1223.00", (4, 4)), ("29-1229.00", (3, 7)),
])
def test_physician_residency_years_are_counted(soc: str, residency: tuple[int, int]) -> None:
    trails = golden(soc, "doctoral_professional", "Internship/residency")
    blue = trails["blue"]
    stage = next(s for s in blue.stages if s.label == "Residency")
    assert (stage.years.low, stage.years.high) == residency
    assert stage.paid and "below" in stage.note
    # 4 years of college + 4 of medical school + residency, all before full pay.
    assert (blue.years_to_start.low, blue.years_to_start.high) == (8 + residency[0],
                                                                  8 + residency[1])
    assert "MCAT (medical school admission test)" in labels(blue, "exam")
    assert "Medical licensing exams (USMLE or COMLEX)" in labels(blue, "exam")
    assert labels(blue, "licence") == ["State medical licence"]
    assert trails["green"].years_to_start.low == blue.years_to_start.low + 1
    assert set(trails) == {"green", "blue", "black"}


def test_software_developer_has_no_licence_and_is_not_generic() -> None:
    trails = golden("15-1252.00", "bachelors")
    assert set(trails) == {"green", "blue", "black"}
    for trail in trails.values():
        assert not trail.generic
        assert not labels(trail, "licence") and not labels(trail, "exam")
        assert trail.stages[0].kind == "school"
        assert "portfolio" in trail.stages[-1].label.casefold()
    assert trails["blue"].years_to_start.low == 4
    assert any("No licence" in line for line in override_for("15-1252.00")["assumptions"])


def test_elementary_teacher_needs_preparation_exams_and_a_licence() -> None:
    trails = golden("25-2021.00", "bachelors")
    assert set(trails) == {"green", "blue"}
    blue = trails["blue"]
    assert "teacher preparation" in blue.stages[0].label
    assert "student teaching" in blue.stages[0].note.casefold()
    assert labels(blue, "exam") == ["State teacher certification exams"]
    assert labels(blue, "licence") == ["State teaching licence or certificate"]
    assert all(STATE_RULE in s.note for s in blue.stages if s.kind in ("exam", "licence"))
    assert blue.years_to_start.low == 4 and trails["green"].years_to_start.low == 5

    changer = golden("25-2021.00", "bachelors", completed=4, life_stage="workforce")
    assert "black" in changer and "Alternative" in changer["black"].name
    assert changer["blue"].stages[0].years.high == 2  # preparation still takes time
    assert override_for("25-2031.00")["title"].startswith("Secondary")


def test_accountant_and_engineer_get_licence_stages_on_generic_degrees() -> None:
    accountant = golden("13-2011.00", "bachelors")["blue"]
    assert accountant.stages[0].label == "Bachelor's degree, full-time"
    assert any("150 semester hours" in (s.note or "") for s in accountant.stages)
    assert accountant.years_to_start.low == 4
    engineer = golden("17-2051.00", "bachelors")["blue"]
    assert labels(engineer, "exam") == ["Fundamentals of Engineering (FE) exam"]
    assert labels(engineer, "licence") == ["Professional Engineer (PE) exam and state licence"]
    assert engineer.years_to_start.low == 4  # the supervised years are paid work in the field


def test_unlisted_occupations_are_generic() -> None:
    assert override_for("11-1011.00") is None
    # Physician specialties share the parent route; advanced-practice nurses do not.
    assert override_for("29-1229.04") is override_for("29-1229.00")
    assert override_for("29-1141") is not None and override_for("29-1141.04") is None
    assert all(trail.generic for trail in build_trails("bachelors"))


# --- the assembled trail map ---------------------------------------------------------------


def test_trail_plan_uses_bls_entry_education_overrides_and_sources(pathways_db: Path) -> None:
    repo = CareerRepository(pathways_db)
    plan = trail_plan(repo, "47-2111.00", "high_school")
    assert plan.occupation.education.level == "high_school"
    assert plan.occupation.education.source == "bls"
    assert plan.occupation.pay.median == 62000 and plan.occupation.pay.source == "bls"
    assert plan.occupation.outlook.annual_openings == 80000
    assert plan.occupation.salary_check is None and plan.higher_runs == []
    assert [trail.id for trail in plan.trails] == ["green", "blue"]
    names = [source.name for source in plan.sources]
    assert names[0].startswith("O*NET") and any("Labor Statistics" in n for n in names)
    assert any("College Board" in n for n in names)
    assert any("state board" in line for line in plan.assumptions)
    assert any("no college credit" in line for line in plan.assumptions)

    nurse = trail_plan(repo, "29-1141.00", "college", 1, 80000)
    assert nurse.occupation.education.source == "override"
    assert nurse.occupation.education.level == "associate"
    assert nurse.occupation.salary_check.status == "typical"
    data = trail_plan(repo, "15-2051.00", "college", 2)
    assert all(trail.generic for trail in data.trails)
    assert any("Typical route" in line for line in data.assumptions)
    assert trail_plan(repo, "99-9999.00", "college") is None


def test_trail_plan_falls_back_to_job_zone_without_bls(career_db: Path) -> None:
    plan = trail_plan(CareerRepository(career_db), "15-2051.00", "college", None, 90000)
    assert plan.occupation.education.source == "job_zone"
    assert plan.occupation.education.level == "bachelors"  # job zone 4
    assert plan.occupation.pay is None and plan.occupation.outlook is None
    assert plan.occupation.salary_check.status == "unknown"
    assert [trail.id for trail in plan.trails] == ["green", "blue", "black"]
    assert "job zone" in plan.assumptions[0]
    assert len(plan.sources) == 2  # O*NET and College Board; no BLS


def test_higher_runs_are_related_jobs_whose_median_meets_the_target(tmp_path: Path) -> None:
    with BLS_FIXTURE.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    for row in rows:
        if row["soc6"] == "15-2051":  # make data scientists poorly paid for this test
            row.update(median="50000", p10="30000", p25="40000", p75="60000", p90="70000")
    bls = tmp_path / "bls.csv"
    with bls.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    db_path = tmp_path / "careers.db"
    build_career_db(ONET_FIXTURE, db_path, bls)
    repo = CareerRepository(db_path)

    plan = trail_plan(repo, "15-2051.00", "college", 0, 80000)
    assert plan.occupation.salary_check.status == "beyond"
    # Nurses (median 90,000) meet the target; electricians (62,000) do not.
    assert [card.soc for card in plan.higher_runs] == ["29-1141.00"]
    assert plan.higher_runs[0].salary_check.status == "typical"
    assert trail_plan(repo, "15-2051.00", "college", 0, 55000).higher_runs == []
    top = trail_plan(repo, "15-2051.00", "college", 0, 65000)
    assert top.occupation.salary_check.status == "top_tenth"
    assert [card.soc for card in top.higher_runs] == ["29-1141.00"]
