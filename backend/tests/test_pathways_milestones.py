"""Milestones, credits and "About this job": what a counsellor adds to a trail.

The three golden cases are the ones a design reviewer playing a veteran counsellor asked to
come out right: a high-school junior aiming at nursing, a college sophomore aiming at
management analyst, and a college senior aiming at law school. No FastAPI here.
"""

from __future__ import annotations

import csv
import itertools
import re
import shutil
from pathlib import Path

import pytest

from app.careers.build import build_career_db
from app.pathways.cards import education_rank
from app.pathways.guidance import guidance_note
from app.pathways.milestones import KINDS, MilestoneContext, try_it_questions, year_key
from app.pathways.plan import trail_plan
from app.pathways.trails import (
    build_drafts,
    build_trails,
    generic_specs,
    load_overrides,
    override_for,
    route_family,
)
from app.repositories.careers import CareerRepository
from app.schemas.pathways import Milestone, Trail
from tests.conftest import BLS_DEMO, ONET_DEMO, ONET_FIXTURE

DS, RN, EL, MD = "15-2051.00", "29-1141.00", "47-2111.00", "29-1216.00"
MA, CPA, TEACHER, LAW = "13-1111.00", "13-2011.00", "25-2021.00", "23-1011.00"
LEVELS = ("none", "high_school", "certificate", "some_college", "associate", "bachelors",
          "masters", "doctoral_professional")
LIFE_STAGES = ("high_school", "college", "graduate_or_professional", "workforce")
# A calendar year, a price, or a length of nothing: none belongs in a milestone.
NONSENSE = re.compile(r"\$|\b(?:19|20)\d{2}\b|\b0 (?:years?|months?)\b|\{|\}|None|\bnan\b")


def by_id(trail: Trail) -> dict[str, Milestone]:
    return {milestone.id: milestone for milestone in trail.milestones}


def ids(trail: Trail) -> list[str]:
    return [milestone.id for milestone in trail.milestones]


def trail_of(plan, rating: str) -> Trail:
    return next(trail for trail in plan.trails if trail.id == rating)


def in_order(trail: Trail, *wanted: str) -> None:
    """Each id is present, and they come in this order."""
    found = ids(trail)
    for milestone_id in wanted:
        assert milestone_id in found, (milestone_id, found)
    positions = [found.index(milestone_id) for milestone_id in wanted]
    assert positions == sorted(positions), list(zip(wanted, positions))


@pytest.fixture
def repo(demo_db: Path) -> CareerRepository:
    return CareerRepository(demo_db)


# --- the three golden cases -------------------------------------------------------------


def test_golden_high_school_junior_aiming_at_nursing(repo) -> None:
    plan = trail_plan(repo, RN, "high_school", None, grade=11)
    for rating in ("green", "blue"):
        trail = trail_of(plan, rating)
        steps = by_id(trail)
        in_order(trail, "class:school-subjects", "class:college-credit", "experience:try-it",
                 "application:program-list", "money:aid-forms",
                 "application:first-applications", "backup:name-a-backup", "exam:nclex",
                 "licence:rn-licence")
        # Science classes.
        subjects = steps["class:school-subjects"]
        assert "biology, chemistry" in subjects.label and subjects.kind == "class"
        assert subjects.timing == "this year and your senior year"
        assert "school counsellor" in subjects.detail
        # Dual-credit or CNA options.
        credit = steps["class:college-credit"]
        assert "dual-credit" in credit.label and "CNA" in credit.label
        assert "nursing assistant" in credit.detail
        # Shadow or volunteer in patient care, with three questions built from the tasks.
        try_it = steps["experience:try-it"]
        assert try_it.label == "Try it first: shadow or volunteer in patient care"
        assert try_it.kind == "experience" and try_it.timing == "this school year"
        assert "Administer medications to patients" in try_it.detail
        assert [line[:2] for line in try_it.detail.split("\n")[2:]] == ["1.", "2.", "3."]
        # Associate and bachelor's programs, and what to check about each.
        programs = steps["application:program-list"]
        assert "associate and bachelor's nursing programs" in programs.label
        for check in ("admits you directly or you apply after prerequisites", "entrance test",
                      "approved by your state board of nursing"):
            assert check in programs.detail, check
        assert programs.timing == "by the end of this school year"
        # Senior fall: FAFSA, net price calculators, apply early.
        money = steps["money:aid-forms"]
        assert "FAFSA" in money.label and "net price calculator" in money.label
        assert money.timing == "the fall of your senior year" and money.kind == "money"
        apply = steps["application:first-applications"]
        assert apply.label.startswith("Apply early") and apply.timing == money.timing
        # A backup that names the two related jobs from "If this doesn't work out".
        backup = steps["backup:name-a-backup"]
        assert backup.kind == "backup"
        for other in plan.about.fallbacks:
            assert other.title in backup.detail
        # Nothing that only makes sense in college.
        assert "application:recruiting" not in steps and "application:decide-cycle" not in steps
    # The grade changes the timing, never the ids.
    senior = trail_of(trail_plan(repo, RN, "high_school", None, grade=12), "green")
    assert ids(senior) == ids(trail_of(plan, "green"))
    assert by_id(senior)["money:aid-forms"].timing == "this fall, as soon as the form opens"
    freshman = trail_of(trail_plan(repo, RN, "high_school", None, grade=9), "green")
    assert by_id(freshman)["class:school-subjects"].timing == "this year and next"


def test_golden_college_sophomore_aiming_at_management_analyst(repo) -> None:
    plan = trail_plan(repo, MA, "college", 1)
    assert [major.name for major in plan.about.majors][0] == "Any major"
    assert "screen on grades" in plan.about.majors[0].note
    for trail in plan.trails:
        steps = by_id(trail)
        in_order(trail, "class:bachelors", "class:grades", "class:statistics",
                 "experience:try-it", "application:recruiting", "experience:case-competition",
                 "experience:case-interviews", "experience:internship", "money:aid-forms",
                 "backup:name-a-backup")
        # Any major, grades are screened.
        assert steps["class:grades"].label == ("Keep your grades up: consulting firms screen on "
                                               "them")
        assert "Any major can lead here" in steps["class:grades"].detail
        assert steps["class:statistics"].label == "Take a statistics course"
        # Ask the career centre now when firms recruit, often a year ahead.
        recruiting = steps["application:recruiting"]
        assert recruiting.label == "Ask the career centre now when consulting firms recruit"
        assert recruiting.timing == "now" and "a year ahead" in recruiting.detail
        assert steps["experience:case-competition"].label == "Enter a case competition"
        assert steps["experience:case-interviews"].label == "Practise case interviews"
        internship = steps["experience:internship"]
        assert internship.label == "Apply for the junior-summer internship"
        assert "career centre" in internship.timing
        assert steps["backup:name-a-backup"].label == "Name a backup"
        assert "Market Research Analysts" in steps["backup:name-a-backup"].detail
        # A typical bachelor's route has no application cycle, exam or licence to list.
        assert not any(milestone.kind in ("exam", "licence") for milestone in trail.milestones)
        assert (trail.credits_total, trail.credits_per_term) == (
            120, {"green": 12, "blue": 15, "black": 18}[trail.id])
    # A senior is past the internship: the list says to ask about recruiting instead.
    senior = trail_of(trail_plan(repo, MA, "college", 3), "blue")
    assert "experience:internship" not in ids(senior)
    assert "application:recruiting" in ids(senior)


def test_golden_college_senior_aiming_at_law_school() -> None:
    context = MilestoneContext("college", 3, None, LAW, (),
                               ("Paralegals and Legal Assistants",))
    trails = build_trails("doctoral_professional", "", "college", 3, override_for(LAW),
                          context=context)
    assert [trail.id for trail in trails] == ["green", "blue"]  # too late for a 3+3 program
    for trail in trails:
        steps = by_id(trail)
        in_order(trail, "class:bachelors", "experience:try-it", "application:decide-cycle",
                 "application:lsac-account", "exam:lsat", "application:recommenders",
                 "application:apply-law-school", "money:compare-offers",
                 "backup:name-a-backup", "class:law-school", "exam:bar-exam",
                 "licence:state-bar")
        # Decide this cycle or a gap year.
        assert steps["application:decide-cycle"].label == ("Decide: apply this cycle, or take a "
                                                           "gap year")
        assert steps["application:decide-cycle"].timing == "now"
        assert steps["application:lsac-account"].label == "Open an LSAC account"
        # LSAT by the summer before applying, with room for a retake.
        lsat = steps["exam:lsat"]
        assert lsat.kind == "exam" and lsat.label == "Take the LSAT"
        assert lsat.timing == "by the summer before you apply, leaving room for a retake"
        # Ask recommenders before graduating.
        assert steps["application:recommenders"].timing == "before you graduate"
        # Apply early in the fall.
        apply = steps["application:apply-law-school"]
        assert apply.label == "Apply to law schools" and apply.timing.startswith(
            "early in the fall")
        # Compare offers on cost, bar passage and employment.
        offers = steps["money:compare-offers"]
        assert offers.label == "Compare offers on cost, bar passage and employment"
        assert offers.kind == "money"
        for word in ("after scholarships", "pass the bar exam", "find work as lawyers"):
            assert word in offers.detail, word
        assert "Paralegals and Legal Assistants" in steps["backup:name-a-backup"].detail
        # Law school has no application cycle for a consulting internship.
        assert "experience:internship" not in steps and "application:recruiting" not in steps
    # A sophomore is not there yet: the test and the application sit later, in trail order.
    early = build_trails("doctoral_professional", "", "college", 1, override_for(LAW),
                         context=MilestoneContext("college", 1, None, LAW))
    blue = next(trail for trail in early if trail.id == "blue")
    assert "application:decide-cycle" not in ids(blue)
    assert "application:lsac-account" not in ids(blue)
    in_order(blue, "backup:name-a-backup", "exam:lsat", "application:apply-law-school",
             "money:compare-offers", "class:law-school")
    assert by_id(blue)["exam:lsat"].timing == "in the year before you apply"
    assert by_id(blue)["application:apply-law-school"].timing.startswith("while you finish:")


# --- ids --------------------------------------------------------------------------------


def test_ids_are_stable_across_recomputation_study_and_living(repo) -> None:
    for soc, stage, done in ((RN, "college", 1), (MA, "college", 1), (EL, "high_school", None),
                             (MD, "college", 3), (TEACHER, "workforce", None)):
        first = trail_plan(repo, soc, stage, done)
        again = trail_plan(repo, soc, stage, done)
        home = trail_plan(repo, soc, stage, done, living="home")
        own = trail_plan(repo, soc, stage, done, living="home", custom_tuition=9000)
        target = trail_plan(repo, soc, stage, done, target_salary=90000)
        for other in (again, home, own, target):
            assert [trail.id for trail in other.trails] == [trail.id for trail in first.trails]
            for mine, theirs in zip(first.trails, other.trails):
                assert mine.milestones == theirs.milestones, (soc, mine.id)


def test_ids_come_from_kind_and_key_never_from_position(repo) -> None:
    # Two years on, the prerequisites are behind the student. Every milestone that is still
    # there has the id it had before, although its place in the list has changed.
    before = by_id(trail_of(trail_plan(repo, RN, "college", 0), "blue"))
    after = by_id(trail_of(trail_plan(repo, RN, "college", 2), "blue"))
    assert "class:prerequisites" in before and "class:prerequisites" not in after
    for milestone_id in ("exam:nclex", "licence:rn-licence", "application:apply-nursing-program",
                         "class:nursing-program", "experience:try-it", "backup:name-a-backup",
                         "money:aid-forms"):
        assert milestone_id in before and milestone_id in after
        assert before[milestone_id].kind == after[milestone_id].kind
    # The same step on two trails of one job shares an id, so a tick survives a change of trail.
    plan = trail_plan(repo, RN, "college", 0)
    assert {"exam:nclex", "licence:rn-licence"} <= set(ids(trail_of(plan, "green"))) & set(
        ids(trail_of(plan, "blue")))
    for trail in plan.trails:
        for milestone in trail.milestones:
            kind, _, key = milestone.id.partition(":")
            assert kind == milestone.kind and kind in KINDS
            assert re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key), milestone.id


def test_every_stage_in_the_templates_and_overrides_has_its_own_key() -> None:
    specs = [("generic", level, spec) for level in LEVELS
             for training in ("", "Apprenticeship", "Internship/residency")
             for spec in generic_specs(level, training)]
    specs += [(code, "override", spec) for code, entry in load_overrides().items()
              for spec in entry.get("trails", [])]
    for where, what, spec in specs:
        keys = [stage.get("key") for stage in spec["stages"]]
        assert all(keys), (where, what, spec["name"])
        assert len(set(keys)) == len(keys), (where, what, spec["name"], keys)
    for code, entry in load_overrides().items():
        for stage in entry.get("append_stages", []):
            assert stage.get("key"), (code, stage["label"])


# --- the two staples ------------------------------------------------------------------


def test_try_it_and_backup_are_on_every_trail() -> None:
    for level, stage, done in itertools.product(LEVELS, LIFE_STAGES, (None, 0, 2, 4, 8)):
        for trail in build_trails(level, "Apprenticeship", stage, done):
            found = ids(trail)
            assert "experience:try-it" in found and "backup:name-a-backup" in found
            assert len(set(found)) == len(found), (level, stage, done, found)


def test_try_it_questions_use_the_tasks_when_there_are_any() -> None:
    plain = try_it_questions(())
    assert len(plain) == 3 and plain[0] == "What does a typical week really look like?"
    one = try_it_questions(("Wire a panel.",))
    assert "“Wire a panel.”" in one[0] and one[1] == plain[1] and len(one) == 3
    two = try_it_questions(("Wire a panel.", "Test circuits.", "Read plans."))
    assert "“Wire a panel.”" in two[0] and "“Test circuits.”" in two[1]
    assert "Read plans." not in " ".join(two) and all(q.endswith("?") for q in plain + two)
    # No tasks in the data: the milestone is still there, with the plain questions.
    trail = build_trails("bachelors", "", "college", 1)[1]
    detail = by_id(trail)["experience:try-it"].detail
    assert "What does a typical week really look like?" in detail and "O*NET" not in detail


def test_backup_wording_follows_the_number_of_fallbacks() -> None:
    def backup(*titles: str) -> str:
        context = MilestoneContext("college", 1, None, DS, (), titles)
        return by_id(build_trails("bachelors", "", "college", 1, context=context)[1])[
            "backup:name-a-backup"].detail

    assert "two related jobs" in backup("Statisticians", "Actuaries")
    assert "Statisticians and Actuaries" in backup("Statisticians", "Actuaries")
    assert "one related job" in backup("Statisticians") and "{second}" not in backup("A")
    none = backup()
    assert "Pick one related job" in none and "career centre" in none and "{first}" not in none


def test_year_keys() -> None:
    assert year_key("high_school", None, None) == "hs"
    assert [year_key("high_school", None, grade) for grade in (9, 10, 11, 12)] == [
        "hs_early", "hs_early", "hs_junior", "hs_senior"]
    assert [year_key("college", done, None) for done in (None, 0, 1, 2, 3, 6)] == [
        "college", "college_first", "college_sophomore", "college_junior", "college_senior",
        "college_senior"]
    assert year_key("graduate_or_professional", 4, None) == "graduate"
    assert year_key("workforce", None, 11) == "workforce"


# --- stages become milestones of the right kind ---------------------------------------


def test_stage_milestones_have_the_right_kind_and_wording(repo) -> None:
    electrician = by_id(trail_of(trail_plan(repo, EL, "high_school", None, grade=12), "blue"))
    assert electrician["application:apply-apprenticeship"].timing == "as you finish high school"
    assert electrician["experience:apprenticeship"].kind == "experience"
    assert electrician["licence:journeyman-licence"].kind == "licence"
    assert "state licensing board" in electrician["licence:journeyman-licence"].detail
    assert "money:training-costs" in electrician and "money:aid-forms" not in electrician
    assert "class:career-tech" in electrician and "class:college-credit" not in electrician

    doctor = trail_of(trail_plan(repo, MD, "graduate_or_professional"), "blue")
    steps = by_id(doctor)
    # The admission test comes before the application; the licensing exams after school.
    in_order(doctor, "class:program-requirements", "experience:try-it",
             "experience:clinical-experience", "application:decide-cycle", "exam:mcat",
             "application:recommenders", "application:apply-medical-school",
             "money:compare-offers", "backup:name-a-backup", "class:medical-school",
             "exam:medical-exams", "experience:residency", "licence:medical-licence")
    assert steps["exam:mcat"].label.startswith("Prepare for and take: MCAT")
    assert "leaving room for a retake" in steps["exam:mcat"].timing
    assert steps["exam:medical-exams"].timing == "after: Medical school"
    assert "class:bachelors" not in steps  # already holds the degree

    accountant = by_id(trail_of(trail_plan(repo, CPA, "college", 2), "blue"))
    assert accountant["application:first-job"].label == "Start work in accounting"
    assert accountant["exam:cpa-exam"].kind == "exam"
    assert accountant["licence:cpa-licence"].kind == "licence"

    # Someone who already has the schooling: the job search is the step.
    scientist = trail_plan(repo, DS, "graduate_or_professional").trails[0]
    assert ids(scientist) == ["experience:try-it", "backup:name-a-backup",
                              "application:job-search"]
    assert by_id(scientist)["application:job-search"].timing == "your next step"


# --- credits ---------------------------------------------------------------------------


def credits(level: str, done: int | None = 0, override: dict | None = None,
            stage: str = "college") -> dict[str, tuple[int | None, int | None]]:
    return {trail.id: (trail.credits_total, trail.credits_per_term)
            for trail in build_trails(level, "", stage, done, override)}


def test_credits_total_and_pace() -> None:
    assert credits("bachelors") == {"green": (120, 12), "blue": (120, 15), "black": (120, 18)}
    assert credits("associate") == {"green": (60, 12), "blue": (60, 15), "black": (60, 18)}
    # The total is the whole degree, not what is left of it.
    assert credits("bachelors", 2)["blue"] == (120, 15)
    # A master's route is paced by its bachelor's stage until that is done.
    assert credits("masters", 1)["blue"] == (120, 15)
    assert set(credits("masters", 4).values()) == {(None, None)}
    assert set(credits("bachelors", 4).values()) == {(None, None)}
    # No degree paced by credits: a certificate, an entry job, an apprenticeship.
    for level in ("none", "high_school", "certificate", "some_college"):
        assert set(credits(level).values()) == {(None, None)}, level
    assert set(credits("high_school", 0, override_for(EL)).values()) == {(None, None)}
    nurse = credits("associate", 0, override_for(RN))
    assert nurse["green"] == (None, None)   # prerequisites plus a cohort program
    assert nurse["blue"] == (120, 15)       # a bachelor's degree in two stages
    assert credits("associate", 2, override_for(RN))["blue"] == (120, 15)
    assert credits("associate", 4, override_for(RN))["black"] == (None, None)  # second degree
    teacher = credits("bachelors", 0, override_for(TEACHER))
    assert teacher == {"green": (120, 12), "blue": (120, 15)}
    lawyer = credits("doctoral_professional", 3, override_for(LAW))
    assert lawyer == {"green": (120, 15), "blue": (120, 15)}
    assert set(credits("doctoral_professional", 4, override_for(LAW)).values()) == {(None, None)}
    # The undergraduate years of a combined 3+3 program are not a whole degree.
    assert credits("doctoral_professional", 0, override_for(LAW))["black"] == (None, None)


# --- About this job --------------------------------------------------------------------


def test_about_has_tasks_majors_fallbacks_and_the_guidance_note(repo) -> None:
    plan = trail_plan(repo, RN, "college", 1)
    about = plan.about
    assert len(about.tasks) == 5 and about.tasks[0].startswith("Administer medications")
    assert all(task.endswith(".") and len(task) <= 200 for task in about.tasks)
    assert [major.name for major in about.majors] == [
        "Nursing", "Pre-nursing or general studies at first"]
    assert "state board of nursing" in about.majors[0].note
    assert [card.title for card in about.fallbacks] == [
        "Licensed Practical and Licensed Vocational Nurses", "Medical Assistants"]
    assert about.guidance_note == guidance_note() == (
        "General guidance written by the CareerQuest team, not an official source.")
    # Fallbacks are full destination cards, so the trail map can show their pay and schooling.
    card = about.fallbacks[0]
    assert card.pay is not None and card.pay.median == 60000 and card.salary_check is None
    assert card.education.level == "certificate"


def test_fallbacks_need_the_same_or_less_schooling_and_a_different_route(repo, tmp_path) -> None:
    for soc in (DS, RN, EL, MD, MA, CPA, TEACHER):
        plan = trail_plan(repo, soc, "college", 0)
        ceiling = education_rank(plan.occupation.education.level)
        assert len(plan.about.fallbacks) == 2, soc
        for card in plan.about.fallbacks:
            assert card.soc != soc
            assert education_rank(card.education.level) <= ceiling, (soc, card.title)
    # A registered nurse is related to physician assistants and physicians in the data, but
    # both need more schooling, so neither is offered as a backup.
    nurse = trail_plan(repo, RN, "college", 0)
    assert not {"Physician Assistants", "General Internal Medicine Physicians"} & {
        card.title for card in nurse.about.fallbacks}

    # Another physician specialty follows the same route: it is not a backup either.
    assert route_family(MD) == route_family("29-1215.00") == "29-1229"
    assert route_family(DS) == DS and route_family("25-2022.00") == "25-2021"
    source = tmp_path / "onet"
    shutil.copytree(ONET_DEMO, source)
    with (source / "occupation_data.csv").open("a", encoding="utf-8", newline="") as handle:
        csv.writer(handle).writerow(["29-1215.00", "Family Medicine Physicians", "Sample."])
    with (source / "job_zones.csv").open("a", encoding="utf-8", newline="") as handle:
        csv.writer(handle).writerow(["29-1215.00", "Family Medicine Physicians", 5, "08/2026",
                                     "Analyst"])
    with (source / "related_occupations.csv").open("a", encoding="utf-8", newline="") as handle:
        csv.writer(handle).writerow([MD, "x", "29-1215.00", "x", "Primary-Short", 0])
    target = tmp_path / "careers.db"
    build_career_db(source, target, BLS_DEMO)
    other = CareerRepository(target)
    assert other.related_socs(MD)[0] == "29-1215.00"
    assert [card.title for card in trail_plan(other, MD, "college", 0).about.fallbacks] == [
        "Physician Assistants", "Registered Nurses"]


def test_about_without_tasks_or_related_data_is_empty_not_broken(tmp_path) -> None:
    source = tmp_path / "onet"
    shutil.copytree(ONET_FIXTURE, source)
    (source / "task_statements.csv").unlink()
    target = tmp_path / "careers.db"
    build_career_db(source, target)
    plan = trail_plan(CareerRepository(target), EL, "workforce")
    assert plan.about.tasks == [] and plan.about.fallbacks == []
    assert plan.about.majors[0].name == "No college major is needed"
    blue = trail_of(plan, "blue")
    assert "What does a typical week really look like?" in by_id(blue)["experience:try-it"].detail
    assert "Pick one related job" in by_id(blue)["backup:name-a-backup"].detail


# --- sweep ---------------------------------------------------------------------------------


def check_milestones(trail: Trail, where: tuple) -> None:
    found = ids(trail)
    assert len(found) == len(set(found)), (where, found)
    assert "experience:try-it" in found and "backup:name-a-backup" in found, where
    for milestone in trail.milestones:
        assert milestone.kind in KINDS and milestone.id.startswith(milestone.kind + ":"), where
        assert milestone.label.strip() and milestone.timing.strip(), (where, milestone.id)
        assert milestone.detail is None or milestone.detail.strip(), (where, milestone.id)
        text = f"{milestone.label} | {milestone.timing} | {milestone.detail or ''}"
        assert not NONSENSE.search(text), (where, milestone.id, text)
    for stage in trail.stages:  # every exam and licence on the trail is a milestone
        if stage.kind in ("exam", "licence"):
            assert any(milestone.kind == stage.kind and (
                milestone.label == stage.label or stage.label in milestone.label
                or milestone.id in ("exam:lsat",)) for milestone in trail.milestones), (
                    where, stage.label)
    if trail.credits_total is None:
        assert trail.credits_per_term is None, where
    else:
        assert trail.credits_total in (60, 120) and trail.credits_per_term in (12, 15, 18)


@pytest.mark.sweep
def test_sweep_every_override_life_stage_year_and_grade() -> None:
    overrides = load_overrides()
    checked = 0
    for code, life_stage, done, grade in itertools.product(
            overrides, LIFE_STAGES, (None, *range(9)), (None, 9, 10, 11, 12)):
        if grade is not None and life_stage != "high_school":
            continue
        entry = overrides[code]
        level = (entry.get("education") or {}).get("level", "bachelors")
        context = MilestoneContext(life_stage, done, grade, f"{code}.00",
                                   ("Do the first task.", "Do the second task."),
                                   ("One Job", "Another Job"))
        drafts = build_drafts(level, "", life_stage, done, entry)
        trails = build_trails(level, "", life_stage, done, entry, context=context)
        assert len(trails) == len(drafts) >= 1
        for trail in trails:
            check_milestones(trail, (code, life_stage, done, grade, trail.id))
            checked += 1
    assert checked > 5000


@pytest.mark.sweep
def test_sweep_generic_templates() -> None:
    for level, training, life_stage, done, grade in itertools.product(
            LEVELS, ("", "Apprenticeship", "Internship/residency",
                     "Moderate-term on-the-job training"),
            LIFE_STAGES, (None, 0, 1, 2, 3, 4, 8), (None, 10, 12)):
        if grade is not None and life_stage != "high_school":
            continue
        for soc in ("15-2051.00", "53-3032.00", None):
            context = MilestoneContext(life_stage, done, grade, soc)
            for trail in build_trails(level, training, life_stage, done, context=context):
                check_milestones(trail, (level, training, life_stage, done, grade, trail.id))
