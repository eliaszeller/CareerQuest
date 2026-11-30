"""Build the trails to one occupation. Deterministic: same inputs, same trails.

A trail's rating (green, blue, black) describes pace and competitiveness only. Cost never
decides the colour: every trail is priced under each "where you study" option instead.

Trails come from generic templates keyed by the entry education level, or from the
hand-written overrides in ``data/route_overrides.v1.json`` for occupations where the generic
answer would be wrong (licensed jobs, apprenticeship trades). Generic trails are flagged so
the UI can say "typical route for jobs at this education level".

**Text is computed from what is left.** The first stress test found trails whose fixed
wording contradicted their own numbers once completed college years shortened them ("a
first paycheck sooner" on the slower trail, "a four-year degree" with two years to go). So
the templates and the overrides file now hold no durations and no comparisons between
trails. This module writes them from the numbers: the name of a paced degree, the "about N
more years of school" sentence, the workload line (from the stages that remain), the
comparative pros and cons (soonest or latest paycheck, lowest or highest tuition, lightest
or heaviest load) and ``effort_rank``. tests/test_pathways_trail_properties.py sweeps every
combination and checks the text against the numbers.

Each stage is a small dict ("spec") until the end, when it becomes a ``Stage``:

    kind, label, years [low, high]   what the student sees
    fte [low, high]                  full-time years of tuition (defaults to ``years``); a
                                     part-time route takes more calendar years, not more credits
    cost                             undergrad | two_year | certificate | masters |
                                     professional | doctoral (omit when nothing is charged)
    prior                            true when college years already completed shorten it
    min_years [low, high]            floor after that subtraction (clinical or licence years)
    floor_label                      label to use when only that floor is left
    may_be_done                      true when earlier college may already cover it (the low
                                     end becomes 0 once a year of college is completed)
    transfer                         false when the stage cannot begin at a community college
    key                              a short, stable name for the stage ("lsat",
                                     "nursing-program"). Milestone ids are built from it, so
                                     it must not change when a label is reworded. The same
                                     step on two trails of one job shares a key.
    paid, in_field                   in_field marks the first paid work in the occupation
    reduced_pay                      paid in the field but below full pay (residency,
                                     apprenticeship): full pay starts when it ends
    overlaps                         on an application stage: it is normally done during the
                                     stage before it, so it adds time only when that stage is
                                     already behind the student
    living                           count room and board (default: unpaid school stages)
    load, intensity                  workload phrase, and 1 (lighter) to 3 (heavier) for
                                     ``effort_rank``; both have defaults from the numbers

A trail spec may also carry ``competitive`` (entry is by competition) and, on the paced
generic degrees, ``pace`` (the words its computed name uses).
"""

from __future__ import annotations

import json
import re
from copy import deepcopy
from functools import lru_cache
from pathlib import Path

from app.pathways.milestones import MilestoneContext, build_milestones
from app.schemas.pathways import Milestone, Money, Stage, Trail, TrailCost, Years

DATA = Path(__file__).resolve().parents[1] / "data"
RATINGS = ("green", "blue", "black")
# The four standard "where you study" rows. A fifth, "my_school", is added when the student
# gives their own school's tuition.
STUDY_OPTIONS = ("community_college_start", "public_in_state", "public_out_of_state",
                 "private_nonprofit")
MY_SCHOOL = "my_school"
ESTIMATE_BUCKETS = ("certificate", "masters", "professional", "doctoral")
UNDERGRADUATE_BUCKETS = ("undergrad", "two_year")
PROGRAM_BUCKETS = ("masters", "professional", "doctoral")
# Credits in the degree a trail is paced by, and the credits a term each pace stands for.
DEGREE_CREDITS = {"undergrad": 120, "two_year": 60}
PACE_CREDITS = {"lighter": 12, "standard": 15, "heavier": 18}
STATE_RULE = "Rules vary by state: confirm with your state board."
GENERIC_LABEL = "Typical route for jobs at this education level. Check the specifics for this job."
ORDER = {"blue": 0, "green": 1, "black": 2}  # ties go to the standard route

APPLY = {"kind": "work", "key": "job-search", "label": "Apply for entry-level jobs in this field",
         "years": [0, 0.25], "paid": False}
ALREADY_QUALIFIED = {
    "name": "You already have the schooling for this",
    "tagline": "Your completed college years cover the degree this job usually asks for.",
    "pros": ["No further tuition on this route", "You can start applying now"],
    "cons": ["Employers may still look for experience, a portfolio or a specific major"],
    "best_for": "Anyone who already holds the degree this job usually asks for.",
}
NO_CLASSES = "No more required school on this route: the work is the job search."


@lru_cache(maxsize=1)
def load_costs() -> dict:
    return json.loads((DATA / "education_costs.v1.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _raw_overrides() -> dict[str, dict]:
    return json.loads((DATA / "route_overrides.v1.json").read_text(encoding="utf-8"))["occupations"]


@lru_cache(maxsize=1)
def load_overrides() -> dict[str, dict]:
    """Overrides keyed by six-digit SOC, with ``same_as`` entries resolved."""
    raw = _raw_overrides()
    resolved: dict[str, dict] = {}
    for code, entry in raw.items():
        if "same_as" in entry:
            base = deepcopy(raw[entry["same_as"]])
            # A variant may only change how long keyed stages take (residency length).
            for trail in base.get("trails", []):
                for stage in trail["stages"]:
                    if stage.get("key") in entry.get("stage_years", {}):
                        stage["years"] = entry["stage_years"][stage["key"]]
            base["title"] = entry.get("title", base.get("title"))
            entry = base
        resolved[code] = entry
    return resolved


def override_for(soc: str) -> dict | None:
    """The override for an O*NET code (15-1252.00) or a six-digit code, if we wrote one.

    O*NET's detailed codes (29-1229.04, a physician specialty) share their parent's
    override unless the entry is marked ``exact``, which is set where the detailed
    occupations follow a different route (advanced-practice nurses under 29-1141).
    """
    entry = load_overrides().get(soc[:7])
    if entry and entry.get("exact") and soc[7:] not in ("", ".00"):
        return None
    return entry


def route_family(soc: str) -> str:
    """The route an occupation follows: the six-digit code of the hand-written entry it uses
    (its own, or the one it shares through ``same_as``), else its own full code. Two
    occupations in one family have the same trails, so neither is a backup for the other."""
    if override_for(soc) is None:
        return soc
    return _raw_overrides()[soc[:7]].get("same_as", soc[:7])


def default_completed(life_stage: str, completed: int | None) -> int:
    """College years already done. Graduate-stage students are assumed to hold a bachelor's."""
    if completed is not None:
        return max(0, min(8, completed))
    return 4 if life_stage == "graduate_or_professional" else 0


# --- words for numbers -------------------------------------------------------------------


def _one(value: float, more: bool = False) -> str:
    """ "4 years", "1 year", "6 months": under a year is said in months."""
    extra = " more" if more else ""
    if 0 < value < 1:
        months = max(1, round(value * 12))
        return f"{months}{extra} month{'s' if months != 1 else ''}"
    return f"{value:g}{extra} year{'s' if value != 1 else ''}"


def duration(low: float, high: float, more: bool = False) -> str:
    """A span of years in plain words: "2 to 3.25 years", "6 months to 1 year", "up to 3
    months". With ``more``: "2 more years"."""
    if high <= 0:
        return "no time"
    if low <= 0:
        return f"up to {_one(high, more)}"
    if low == high:
        return _one(low, more)
    if (low < 1) == (high < 1):
        unit = _one(high, more).split(" ", 1)[1]
        first = f"{max(1, round(low * 12))}" if high < 1 else f"{low:g}"
        return f"{first} to {_one(high, more).split(' ', 1)[0]} {unit}"
    return f"{_one(low)} to {_one(high, more)}"


def _dollars(amount: Money) -> str:
    if amount.low == amount.high:
        return f"${amount.low:,}"
    return f"${amount.low:,} to ${amount.high:,}"


# --- generic templates -------------------------------------------------------------------


def _training_stage(training: str) -> dict | None:
    """The BLS on-the-job training category as a paid stage in the field."""
    low = (training or "").casefold()
    if "short-term" in low:
        return {"kind": "training", "key": "job-training",
                "label": "On-the-job training (about a month or less)",
                "years": [0, 0.1], "paid": True, "in_field": True}
    if "moderate-term" in low:
        return {"kind": "training", "key": "job-training",
                "label": "On-the-job training (one month to a year)",
                "years": [0.1, 1], "paid": True, "in_field": True}
    if "long-term" in low:
        return {"kind": "training", "key": "job-training",
                "label": "On-the-job training (more than a year)",
                "years": [1, 2], "paid": True, "in_field": True}
    if "apprentice" in low:
        return {"kind": "training", "key": "job-training",
                "label": "Learn on the job as a helper or trainee", "years": [1, 4],
                "paid": True, "in_field": True, "reduced_pay": True,
                "note": "Length varies by employer and trade."}
    if "internship" in low or "residency" in low:
        return {"kind": "training", "key": "job-training",
                "label": "Supervised internship or residency", "years": [1, 3],
                "paid": True, "in_field": True, "reduced_pay": True,
                "note": "Usually paid, often below full pay. Length varies by field."}
    return None


def _school(key: str, label: str, years: list[float], cost: str,
            fte: list[float] | None = None, prior: bool = True, **extra) -> dict:
    return {"kind": "school", "key": key, "label": label, "years": years, "fte": fte or years,
            "cost": cost, "paid": False, "prior": prior, **extra}


def _application(key: str, label: str, note: str, years: tuple[float, float] = (1, 1),
                 overlaps: bool = True) -> dict:
    spec = {"kind": "application", "key": key, "label": label, "years": list(years),
            "paid": False, "note": note}
    if overlaps:
        spec["overlaps"] = True
    return spec


def _trail(rating: str, name: str, tagline: str, stages: list[dict], pros: list[str],
           cons: list[str], best_for: str, **extra) -> dict:
    return {"rating": rating, "name": name, "tagline": tagline, "stages": stages, "pros": pros,
            "cons": cons, "best_for": best_for, **extra}


# Fixed pros and cons say what a pace is like. They never compare trails or state a length:
# those lines are computed in ``_compare``.
GREEN_PROS = ["Room for a job or family commitments", "A hard semester does less damage"]
GREEN_CONS = ["Some aid and scholarships need full-time enrolment: check before you plan a "
              "lighter load"]
BLUE_PROS = ["The route most programs are designed around", "Aid and scholarships usually "
             "assume full-time study"]
BLUE_CONS = ["Little time for paid work during terms"]
BLACK_PROS = ["Summer terms keep you moving without long breaks"]
BLACK_CONS = ["Little slack: one bad term can undo the time saved",
              "Not every school offers or allows it"]
PROGRAM_APPLICATION = ("Most programs take applications about a year before you start. "
                       "Admission is selective: ask each program for its deadlines.")


def _bachelors(rating: str) -> dict:
    return {
        "green": _school("bachelors", "Bachelor's degree at a lighter load", [5, 5], "undergrad",
                         [4, 4]),
        "blue": _school("bachelors", "Bachelor's degree, full-time", [4, 4], "undergrad"),
        "black": _school("bachelors", "Bachelor's degree, accelerated", [3, 3.5], "undergrad",
                         [3.5, 4],
                         note="Uses summer terms or credit earned in high school."),
    }[rating]


def generic_specs(level: str, training: str = "") -> list[dict]:
    """The design's template table: up to three trail specs for an entry education level."""
    job_training = _training_stage(training)
    after = [job_training] if job_training else []

    if level in ("none", "high_school"):
        trails = [
            _trail("green", "Start in an entry job", "Get hired and learn on the job.",
                   [dict(APPLY), *after],
                   ["Paid from the first day on the job", "No tuition"],
                   ["Starting pay is usually the lowest for the job",
                    "Progress depends on what the employer teaches you"],
                   "Anyone who needs to earn right away."),
            _trail("blue", "Short certificate first", "A short course, then apply.",
                   [_school("certificate", "Short certificate or course in the field",
                            [0.25, 1], "certificate", prior=False,
                            load="classes for a few months to a year, often possible "
                                 "alongside a job"),
                    dict(APPLY), *after],
                   ["Shows employers you know the basics", "Can lead to a better first job"],
                   ["Tuition before any paycheck", "Not every employer asks for it"],
                   "Anyone who wants some training before applying."),
        ]
        if "apprentice" in (training or "").casefold():
            trails.append(_trail(
                "black", "Registered apprenticeship", "Competitive entry, then paid training.",
                [{"kind": "application", "key": "apply-apprenticeship",
                  "label": "Apply for a registered apprenticeship",
                  "years": [0, 0.5], "paid": False,
                  "note": "Entry is competitive and may include an aptitude test."},
                 {"kind": "training", "key": "apprenticeship",
                  "label": "Registered apprenticeship: paid work plus classes", "years": [1, 6],
                  "paid": True, "in_field": True, "reduced_pay": True,
                  "load": "full-time paid work plus required classes",
                  "note": "Length varies by trade."}],
                ["Paid while you train", "Ends in a recognised credential"],
                ["Competitive to get into", "A multi-year commitment to one employer or sponsor"],
                "Anyone ready to commit to the trade and compete for a place.",
                competitive=True))
        return trails

    if level in ("certificate", "some_college"):
        some = level == "some_college"
        label = "College courses in the field" if some else "Certificate program"
        key = "courses" if some else "certificate"
        return [
            _trail("green", "Part-time while working", "Study around a job.",
                   [_school(key, f"{label}, part-time", [1, 2], "certificate", [0.5, 1],
                            prior=some, living=False), dict(APPLY), *after],
                   ["Keep earning while you study", "A hard term does less damage"],
                   ["Study on top of a job is tiring"],
                   "Anyone who cannot stop working to study."),
            _trail("blue", "Full-time certificate" if not some else "Full-time courses",
                   "The standard route.",
                   [_school(key, f"{label}, full-time", [0.5, 1], "certificate", prior=some),
                    dict(APPLY), *after],
                   ["Your full attention is on the program"],
                   ["Little time for paid work while enrolled"],
                   "Anyone who can study full-time for the length of the program."),
        ]

    if level == "associate":
        return [
            _trail("green", "Associate degree, part-time",
                   "An associate degree at a lighter load.",
                   [_school("associate", "Associate degree, part-time", [3, 3], "two_year",
                            [2, 2]), *after],
                   GREEN_PROS, GREEN_CONS, "Anyone balancing school with a job or family.",
                   pace=("Part-time", "part-time")),
            _trail("blue", "Associate degree, full-time", "The standard associate degree.",
                   [_school("associate", "Associate degree, full-time", [2, 2], "two_year"),
                    *after],
                   BLUE_PROS, BLUE_CONS, "Anyone who can study full-time.",
                   pace=("Full-time", "full-time")),
            _trail("black", "Associate degree, accelerated",
                   "An associate degree with summer terms.",
                   [_school("associate", "Associate degree with summer terms", [1.5, 1.5],
                            "two_year", [2, 2]), *after],
                   BLACK_PROS, BLACK_CONS, "Anyone who can study year-round.",
                   pace=("Accelerated", "accelerated")),
        ]

    if level == "bachelors":
        return [
            _trail("green", "Bachelor's degree at a lighter load",
                   "A bachelor's degree with breathing room.", [_bachelors("green"), *after],
                   GREEN_PROS, GREEN_CONS, "Anyone balancing school with a job or family.",
                   pace=("Lighter load", "at a lighter load")),
            _trail("blue", "Bachelor's degree, full-time", "The standard bachelor's degree.",
                   [_bachelors("blue"), *after], BLUE_PROS, BLUE_CONS,
                   "Anyone who can study full-time.", pace=("Full-time", "full-time")),
            _trail("black", "Bachelor's degree, accelerated",
                   "A bachelor's degree with summer terms or earned credit.",
                   [_bachelors("black"), *after], BLACK_PROS, BLACK_CONS,
                   "Anyone arriving with credit or willing to study year-round.",
                   pace=("Accelerated", "accelerated")),
        ]

    if level == "masters":
        apply_masters = _application("apply-masters", "Apply to master's programs",
                                     PROGRAM_APPLICATION)
        return [
            _trail("green", "Work, then a part-time master's", "A bachelor's degree, a job, then "
                   "graduate study around work.",
                   [_bachelors("blue"),
                    {"kind": "work", "key": "related-work", "label": "Work in a related job",
                     "years": [1, 3], "paid": True},
                    dict(apply_masters),
                    _school("masters", "Master's degree, part-time while working", [2, 3],
                            "masters", [1, 2], prior=False, living=False), *after],
                   ["You earn while you study", "Some employers help pay for the degree"],
                   ["Study on top of a job is tiring"],
                   "Anyone who wants to earn before, and during, graduate school."),
            _trail("blue", "Full-time master's", "A bachelor's degree, then graduate school.",
                   [_bachelors("blue"), dict(apply_masters),
                    _school("masters", "Master's degree, full-time", [1, 2], "masters",
                            prior=False), *after],
                   BLUE_PROS, ["Graduate tuition", "Little time for paid work"],
                   "Anyone who can keep studying full-time after the bachelor's degree."),
            _trail("black", "Combined 4+1, where offered", "Bachelor's and master's in one "
                   "combined program.",
                   [_bachelors("blue"),
                    _application("apply-combined-program", "Apply to the combined program",
                                 "Only some schools offer this, and you usually apply during "
                                 "the bachelor's degree: ask your department when.",
                                 years=(0, 0), overlaps=False),
                    _school("masters", "Master's year of a combined 4+1 program", [1, 1],
                            "masters", prior=False, intensity=3,
                            load="a full load, with graduate classes starting in the final "
                                 "undergraduate year")],
                   ["One application, one school"],
                   ["Graduate-level classes during the bachelor's degree",
                    "Offered by some schools and programs only"],
                   "Strong students whose school offers a combined program.",
                   max_completed=3, competitive=True),
        ]

    # doctoral_professional
    program = "Doctoral or professional program"
    varies = "Length varies by field: ask programs for their usual time to finish."
    apply_program = _application("apply-program", "Apply to programs", PROGRAM_APPLICATION)
    return [
        _trail("green", "A working gap, then the program", "A bachelor's degree, time in work, "
               "then the program.",
               [_bachelors("blue"),
                {"kind": "work", "key": "work-gap",
                 "label": "Work, save or strengthen your application",
                 "years": [1, 2], "paid": True},
                dict(apply_program),
                _school("program", program, [3, 7], "doctoral", prior=False, note=varies),
                *after],
               ["Time to save and to be sure of the choice",
                "Work experience can strengthen an application"],
               ["A gap between college and the program"],
               "Anyone who wants experience or savings before a long program."),
        _trail("blue", "Straight through", "A bachelor's degree, then the program.",
               [_bachelors("blue"), dict(apply_program),
                _school("program", program, [3, 7], "doctoral", prior=False, note=varies),
                *after],
               ["The standard route", "No gap in study habits"],
               ["Many years of school in a row", "Admission is selective"],
               "Anyone sure of the goal and ready to keep studying."),
        _trail("black", "Combined or accelerated program, where offered", "Competitive programs "
               "that compress the bachelor's stage.",
               [_application("apply-combined-program", "Apply to a combined program",
                             "You usually apply from high school or early in college.",
                             years=(0, 0), overlaps=False),
                _school("bachelors", "Bachelor's stage of a combined program", [3, 3], "undergrad",
                        transfer=False, intensity=3, load="a heavy load from the first year"),
                _school("program", program, [3, 7], "doctoral", prior=False, note=varies),
                *after],
               ["A place in the program is settled early"],
               ["Very competitive entry", "Offered by some schools and fields only"],
               "Top students who are certain of the field early.",
               max_completed=2, competitive=True),
    ]


# --- turning specs into stages -----------------------------------------------------------


def _pair(value) -> tuple[float, float]:
    low, high = (value[0], value[1]) if isinstance(value, (list, tuple)) else (value, value)
    return float(low), float(max(low, high))


def _add_note(stage: dict, text: str) -> None:
    stage["note"] = f"{stage['note']} {text}" if stage.get("note") else text


def _apply_prior(stages: list[dict], completed: float) -> tuple[list[dict], bool]:
    """Shorten "prior" stages by college years already completed; drop the ones fully covered.

    Returns the stages that are left and whether anything was shortened or dropped. Each kept
    stage gains ``done``: the undergraduate years that came before it, which the
    community-college-start pricing needs. Application stages that normally overlap the
    stage before them get their real length here.
    """
    credit = float(completed)
    undergrad_done = 0.0
    changed = False
    before: float | None = None  # years left (high) of the last school, work or training stage
    result = []
    for spec in stages:
        stage = dict(spec)
        # Every stage in the templates and the overrides file has a key. This is the safety
        # net for one that does not: its original label, which is at least not its position.
        stage.setdefault("key", _slug(stage["label"]))
        low, high = _pair(stage["years"])
        fte_low, fte_high = _pair(stage.get("fte", stage["years"]))
        used = 0.0
        if stage.get("prior") and credit > 0 and fte_high > 0:
            used = min(credit, fte_high)
            credit -= used
            changed = True
            share = (fte_high - used) / fte_high
            low, high, fte_low, fte_high = (round(v * share, 2)
                                            for v in (low, high, fte_low, fte_high))
            at_floor = False
            if "min_years" in stage:
                floor_low, floor_high = _pair(stage["min_years"])
                at_floor = low < floor_low or high < floor_high
                low, fte_low = max(low, floor_low), max(fte_low, floor_low)
                high, fte_high = max(high, floor_high), max(fte_high, floor_high)
            if at_floor and stage.get("floor_label"):
                stage["label"] = stage["floor_label"]
            elif high > 0:
                stage["label"] = f"{stage['label']}, the part you have left"
        if stage.get("may_be_done") and completed >= 1 and low > 0:
            low = fte_low = 0.0
            changed = True
            _add_note(stage, "Your earlier college courses may already cover some or all of "
                             "these: ask the program which count.")
        # A non-prior undergraduate stage (clinical years, an accelerated second degree) cannot
        # be taken at a community college, so it is never priced as one.
        stage["done"] = undergrad_done + used if stage.get("prior") else 99.0
        if stage.get("cost") == "undergrad":
            undergrad_done += used + fte_high
        if stage.get("prior") and high <= 0:
            before = 0.0
            continue
        if stage["kind"] == "application" and stage.get("overlaps"):
            cycle = high
            ahead = max(0.0, round(cycle - (before or 0.0), 2))
            low = fte_low = 0.0
            high = fte_high = ahead
            if ahead > 0:
                _add_note(stage, "If you have already applied and been accepted, this adds no "
                                 f"time. If not, allow {duration(0, ahead)} before you can "
                                 "start.")
            else:
                _add_note(stage, "Normally done during the stage before it, so it adds no "
                                 "time if you apply on schedule.")
        elif stage["kind"] in ("school", "work", "training"):
            before = high
        stage["years"], stage["fte"] = [low, high], [fte_low, fte_high]
        result.append(stage)
    return result, changed


def _slug(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", label.casefold()).strip("-")[:40] or "stage"


def _credits(spec_stages: list[dict], stages: list[dict]) -> tuple[int | None, int | None]:
    """(credits in the degree, credits a term) for a trail paced by an undergraduate degree.

    A bachelor's degree is 120 credits and an associate degree 60; a lighter, standard or
    heavier pace is 12, 15 or 18 credits a term. Both are None when credits do not apply:
    no undergraduate stage is left, or what is left is not a whole degree (prerequisite
    courses, the undergraduate years of a combined program, a second accelerated degree).
    """
    left = next((stage for stage in stages if stage["kind"] == "school"
                 and stage.get("cost") in UNDERGRADUATE_BUCKETS and stage["years"][1] > 0), None)
    if left is None:
        return None, None
    same = [spec for spec in spec_stages if spec.get("cost") == left["cost"]]
    full_time_low = sum(_pair(spec.get("fte", spec["years"]))[0] for spec in same)
    if left["cost"] == "undergrad":
        whole_degree = full_time_low >= 3.5
    else:
        whole_degree = len(same) == 1 and full_time_low >= 2
    if not whole_degree:
        return None, None
    ratio = _ratio(left)
    pace = "lighter" if ratio < 0.95 else "heavier" if ratio > 1.05 else "standard"
    return DEGREE_CREDITS[left["cost"]], PACE_CREDITS[pace]


def _sum(stages: list[dict]) -> tuple[float, float]:
    return (round(sum(stage["years"][0] for stage in stages), 2),
            round(sum(stage["years"][1] for stage in stages), 2))


def _years_to_start(stages: list[dict]) -> Years:
    """Years before the first paid work in the field (every stage, if none is marked)."""
    for index, stage in enumerate(stages):
        if stage.get("in_field"):
            low, high = _sum(stages[:index])
            return Years(low=low, high=high)
    low, high = _sum(stages)
    return Years(low=low, high=high)


def _years_to_full_pay(stages: list[dict], start: Years) -> Years | None:
    """Years until pay is no longer a trainee's: the end of the last reduced-pay stage."""
    last = max((i for i, stage in enumerate(stages) if stage.get("reduced_pay")), default=None)
    if last is None:
        return None
    low, high = _sum(stages[:last + 1])
    if (low, high) == (start.low, start.high):
        return None
    return Years(low=low, high=high)


def _school_years(stages: list[dict]) -> tuple[float, float]:
    return _sum([stage for stage in stages if stage["kind"] == "school"])


def _ratio(stage: dict) -> float:
    return stage["fte"][1] / stage["years"][1] if stage["years"][1] > 0 else 1.0


def _intensity(stage: dict) -> int:
    """1 lighter than a standard full-time load, 2 standard, 3 heavier. 0: not a load."""
    if "intensity" in stage:
        return int(stage["intensity"])
    if stage["years"][1] <= 0:
        return 0
    if stage["kind"] == "school":
        ratio = _ratio(stage)
        if ratio < 0.95:
            return 1
        if ratio > 1.05 or stage.get("cost") in ("professional", "doctoral"):
            return 3
        return 2
    if stage["kind"] == "training" and stage.get("paid"):
        return 2
    if stage["kind"] == "work" and stage.get("paid") and not stage.get("in_field"):
        return 1  # a working gap is a break from study
    return 0


def _effort(spec: dict, stages: list[dict]) -> float:
    """How demanding what is left is: the time-weighted load, plus competitive entry."""
    weight = total = 0.0
    for stage in stages:
        level = _intensity(stage)
        if level:
            weight += stage["years"][1]
            total += level * stage["years"][1]
    score = total / weight if weight else 0.0
    return round(score + (0.5 if spec.get("competitive") else 0.0), 3)


def _load_phrase(stage: dict) -> str | None:
    if stage.get("load"):
        return stage["load"]
    if stage["years"][1] <= 0:
        return None
    ratio = _ratio(stage)
    bucket = stage.get("cost")
    if stage["kind"] == "school":
        if bucket == "undergrad":
            if ratio < 0.95:
                return "about 12 credits a term, a lighter load that leaves room for a job"
            if ratio > 1.05:
                return ("about 18 credits a term, plus summer terms or credit you have "
                        "already earned")
            return "about 15 credits a term, the standard full-time load"
        if bucket in ("professional", "doctoral"):
            return "full-time, and heavier than a standard college load"
        if bucket == "masters":
            return ("evening or weekend classes beside a job" if ratio < 0.95
                    else "full-time graduate study")
        if ratio < 0.95:
            return "a few classes a term alongside a job"
        if ratio > 1.05:
            return "year-round classes, including summer terms"
        return "a full-time class schedule"
    if stage["kind"] == "training" and stage.get("paid"):
        return "full-time paid work while you train"
    return None


def _short(label: str) -> str:
    return label.split(" (")[0].split(",")[0].split(":")[0].strip()


def _workload(stages: list[dict]) -> str:
    """One line on the load of what is left, stage by stage (at most three)."""
    parts: list[tuple[str, str]] = []
    for stage in stages:
        phrase = _load_phrase(stage)
        if phrase and all(phrase != seen for _, seen in parts):
            parts.append((_short(stage["label"]), phrase))
    if not parts:
        return NO_CLASSES
    if len(parts) == 1:
        phrase = parts[0][1]
        return phrase[0].upper() + phrase[1:] + "."
    return " ".join(f"{label}: {phrase}." for label, phrase in parts[:3])


def _tens(value: float) -> int:
    return int(round(value / 10.0)) * 10


def _costs(stages: list[dict], living_mode: str = "campus",
           custom_tuition: int | None = None) -> list[TrailCost]:
    """Price the trail under each study option. Tuition follows credits; living follows time.

    Living costs are their own switch: "campus" counts room and board for every unpaid school
    year under every option, "home" counts none. They no longer depend on the study option.
    """
    data = load_costs()
    price = data["tuition_per_year"]
    board = data["room_and_board_per_year"]
    notes = data["notes"]
    has_school = any(stage.get("cost") for stage in stages)
    own_years = any(stage.get("cost") in UNDERGRADUATE_BUCKETS and stage["fte"][1] > 0
                    for stage in stages)
    options = [*STUDY_OPTIONS, *([MY_SCHOOL] if custom_tuition is not None else [])]
    rows = []
    for study in options:
        tuition = [0.0, 0.0]
        living = [0.0, 0.0]
        used: list[str] = []

        def note(key: str, used: list[str] = used) -> None:
            if key not in used:
                used.append(key)

        counted = False
        for stage in stages:
            bucket = stage.get("cost")
            years = stage["years"]
            fte = stage["fte"]
            if bucket == "undergrad":
                for i in (0, 1):
                    at_college = 0.0
                    if study == MY_SCHOOL:
                        rate = float(custom_tuition or 0)
                    elif study == "community_college_start":
                        if stage.get("transfer", True):
                            at_college = min(fte[i], max(
                                0.0, data["community_college_start_years"] - stage["done"]))
                        else:
                            note("no_transfer")
                        rate = price["public_in_state"]
                    else:
                        rate = price[study]
                    tuition[i] += at_college * price["community_college"] \
                        + (fte[i] - at_college) * rate
            elif bucket == "two_year":
                if study == MY_SCHOOL:
                    for i in (0, 1):
                        tuition[i] += fte[i] * float(custom_tuition or 0)
                else:
                    note("two_year")
                    for i in (0, 1):
                        tuition[i] += fte[i] * price["community_college"]
            elif bucket in ESTIMATE_BUCKETS:
                note("estimate")
                if bucket == "doctoral":
                    note("doctoral")
                estimate = data["estimates_per_year"][bucket]
                tuition[0] += fte[0] * estimate["low"]
                tuition[1] += fte[1] * estimate["high"]
            counts_living = stage.get("living", stage["kind"] == "school" and not stage["paid"])
            if counts_living and living_mode != "home" and years[1] > 0:
                counted = True
                for i in (0, 1):
                    living[i] += years[i] * board
        if not has_school:
            used.append("earning")
        else:
            used.insert(0, "sticker")
            if study == MY_SCHOOL:
                note("my_school" if own_years else "my_school_no_effect")
            elif not own_years:
                # Only graduate, professional or certificate study is left. (A two-year
                # program is priced the same everywhere too, and its own note says why.)
                note("study_no_effect")
            if living_mode == "home":
                note("home")
            elif not counted:
                note("working")
        rows.append(TrailCost(
            study=study, label=data["study_labels"][study],
            tuition=Money(low=_tens(tuition[0]), high=_tens(max(tuition))),
            living=Money(low=_tens(living[0]), high=_tens(max(living))),
            living_counted=counted,
            estimate="estimate" in used,
            note=" ".join(notes[key] for key in used) or None,
        ))
    return rows


def _stage(spec: dict) -> Stage:
    note = spec.get("note")
    # Design rule: every licence or licensing-exam stage in an override carries this line.
    if spec.get("state_rules") and STATE_RULE.casefold() not in (note or "").casefold():
        note = f"{note} {STATE_RULE}" if note else STATE_RULE
    low, high = _pair(spec["years"])
    return Stage(kind=spec["kind"], label=spec["label"], years=Years(low=low, high=high),
                 paid=bool(spec.get("paid")), note=note)


# --- text from the numbers ---------------------------------------------------------------


def _name(spec: dict, stages: list[dict], changed: bool) -> str:
    """A paced degree is named by what is left of it: "About 2 more years, full-time"."""
    pace = spec.get("pace")
    low, high = _school_years(stages)
    if not pace or high <= 0:
        return spec["name"]
    if changed:
        return f"About {duration(low, high, more=True)}, {pace[1]}"
    return f"{pace[0]}, about {duration(low, high)}"


def _tagline(spec: dict, stages: list[dict], changed: bool) -> str:
    """The hand-written line describes the whole route, so it is only used for the whole
    route. Once completed years change it, the line lists what is actually left."""
    low, high = _school_years(stages)
    if changed:
        main = [stage["label"] for stage in stages
                if stage["kind"] in ("school", "training")
                or (stage["kind"] == "work" and stage.get("paid") and stage["years"][1] > 0)]
        text = ("Left for you: " + "; then ".join(main[:4]) + ".") if main else spec["tagline"]
    else:
        text = spec["tagline"]
    if high > 0:
        text += (f" About {duration(low, high, more=True)} of school." if changed
                 else f" About {duration(low, high)} of school.")
    return text


def _signature(stages: list[Stage]) -> tuple:
    return tuple((s.kind, s.label, s.years.low, s.years.high, s.paid) for s in stages)


class _Draft:
    """One trail before the comparisons with its neighbours are written."""

    def __init__(self, spec: dict, text: dict, stages: list[dict], changed: bool,
                 generic: bool, living: str, custom_tuition: int | None) -> None:
        self.spec = spec
        self.rating: str = spec["rating"]
        self.generic = generic
        self.stage_specs = stages
        self.stages = [_stage(stage) for stage in stages]
        self.name = _name(text, stages, changed) if text is spec else text["name"]
        self.tagline = _tagline(text, stages, changed) if text is spec else text["tagline"]
        self.pros = list(text["pros"])
        self.cons = list(text["cons"])
        self.best_for = text["best_for"]
        self.workload = _workload(stages)
        self.start = _years_to_start(stages)
        self.full_pay = _years_to_full_pay(stages, self.start)
        self.school = _school_years(stages)
        self.effort = _effort(spec, stages)
        self.costs = _costs(stages, living, custom_tuition)
        self.credits_total, self.credits_per_term = _credits(spec["stages"], stages)
        self.effort_rank = 1

    @property
    def middle(self) -> float:
        return (self.start.low + self.start.high) / 2

    def tuition(self, study: str) -> float:
        cost = next(row for row in self.costs if row.study == study)
        return (cost.tuition.low + cost.tuition.high) / 2

    def trail(self, milestones: list[Milestone] | None = None) -> Trail:
        return Trail(
            id=self.rating, rating=self.rating, name=self.name, tagline=self.tagline,
            generic=self.generic, stages=self.stages, years_to_start=self.start,
            years_to_full_pay=self.full_pay, effort_rank=self.effort_rank,
            workload=self.workload, pros=self.pros, cons=self.cons, best_for=self.best_for,
            costs=self.costs, credits_total=self.credits_total,
            credits_per_term=self.credits_per_term, milestones=milestones or [],
        )


def _draft(spec: dict, completed: int, generic: bool, templated: bool, living: str,
           custom_tuition: int | None) -> _Draft | None:
    """One trail from a spec. ``templated`` specs come from the generic table, whose wording
    describes a degree and stops making sense once the degree is already done."""
    if completed < spec.get("min_completed", 0) or completed > spec.get("max_completed", 8):
        return None
    stages, changed = _apply_prior(spec["stages"], completed)
    text = spec
    schooling_left = any(stage["kind"] == "school" for stage in stages)
    had_schooling = any(stage["kind"] == "school" for stage in spec["stages"])
    if not stages:
        stages = [dict(APPLY, fte=[0, 0.25], done=0.0,
                       note="You already have the schooling this route asks for.")]
    if had_schooling and not schooling_left and templated:
        text = {**spec, **ALREADY_QUALIFIED}
        if all(stage["label"] != APPLY["label"] for stage in stages):
            # Nothing but the job is left: say that getting hired still takes a little time.
            stages.insert(0, dict(APPLY, fte=[0, 0.25], done=0.0))
    return _Draft(spec, text, stages, changed, generic, living, custom_tuition)


def _compare(drafts: list[_Draft]) -> None:
    """Set ``effort_rank`` and add the pros and cons that compare the trails, from the numbers.

    A claim is only made when it is strictly true of this trail against every other one, on
    both ends of its range, so "soonest" can never appear on a trail that is not.
    """
    efforts = sorted({draft.effort for draft in drafts})
    ranks: dict[float, int] = {}
    rank = 0
    previous: float | None = None
    for effort in efforts:
        if previous is None or effort - previous > 0.05:
            rank += 1
        ranks[effort] = rank
        previous = effort
    for draft in drafts:
        draft.effort_rank = ranks[draft.effort]
    if len(drafts) < 2:
        return
    for draft in drafts:
        others = [other for other in drafts if other is not draft]
        span = duration(draft.start.low, draft.start.high)
        if all(draft.start.low <= o.start.low and draft.start.high <= o.start.high
               and draft.middle < o.middle - 0.01 for o in others):
            draft.pros.append("The soonest first paycheck in the field of these trails "
                              f"({span})")
        if all(draft.start.low >= o.start.low and draft.start.high >= o.start.high
               and draft.middle > o.middle + 0.01 for o in others):
            draft.cons.append("The latest first paycheck in the field of these trails "
                              f"({span})")
        in_state = next(row for row in draft.costs if row.study == "public_in_state")
        if all(draft.tuition(study) < o.tuition(study) - 1 for o in others
               for study in STUDY_OPTIONS):
            draft.pros.append("The lowest tuition of these trails "
                              f"({_dollars(in_state.tuition)} at in-state public prices)")
        if all(draft.tuition(study) > o.tuition(study) + 1 for o in others
               for study in STUDY_OPTIONS):
            draft.cons.append("The highest tuition of these trails "
                              f"({_dollars(in_state.tuition)} at in-state public prices)")
        if all(draft.effort_rank < o.effort_rank for o in others):
            draft.pros.append("The least demanding pace of these trails")
        if all(draft.effort_rank > o.effort_rank for o in others):
            draft.cons.append("The most demanding pace of these trails")


def build_drafts(level: str, training: str = "", life_stage: str = "college",
                 college_years_completed: int | None = None, override: dict | None = None,
                 living: str = "campus", custom_tuition: int | None = None) -> list[_Draft]:
    """The trails with their working (``stage_specs``, ``effort``) still attached. The
    property tests read these; everything else wants ``build_trails``."""
    completed = default_completed(life_stage, college_years_completed)
    generic = override is None
    templated = not (override and override.get("trails"))
    if not templated:
        specs = deepcopy(override["trails"])
    else:
        specs = generic_specs(level, training)
        if override:
            for spec in specs:
                spec["stages"] = [*spec["stages"], *deepcopy(override.get("append_stages", []))]

    def drafts_from(items: list[dict], is_generic: bool, is_templated: bool) -> list[_Draft]:
        built = (_draft(spec, completed, is_generic, is_templated, living, custom_tuition)
                 for spec in items)
        return [draft for draft in built if draft]

    built = drafts_from(specs, generic, templated)
    if not built:
        # Every trail was ruled out by min/max completed years: fall back to the generic
        # templates for this level rather than return nothing.
        built = drafts_from(generic_specs(level, training), True, True)
    # Duplicates appear when completed years erase what made the paces differ. Keep the
    # standard (blue) one first, then green, then black.
    kept: dict[tuple, _Draft] = {}
    for rating in ("blue", "green", "black"):
        for draft in built:
            if draft.rating == rating:
                kept.setdefault(_signature(draft.stages), draft)
    unique = {draft.rating: draft for draft in kept.values()}
    drafts = [unique[rating] for rating in RATINGS if rating in unique]
    _compare(drafts)
    return drafts


def build_trails(level: str, training: str = "", life_stage: str = "college",
                 college_years_completed: int | None = None, override: dict | None = None,
                 living: str = "campus", custom_tuition: int | None = None,
                 context: MilestoneContext | None = None) -> list[Trail]:
    """Trails for one occupation, ordered green, blue, black. Always at least one.

    ``override`` is that occupation's entry from the overrides file. With ``trails`` it
    replaces the generic templates; with ``append_stages`` it adds licence, exam or
    experience stages to the end of each generic trail. ``living`` is "campus" or "home";
    ``custom_tuition`` adds a "my_school" cost row priced at the student's own figure.
    ``context`` says who the milestones are for (grade, the job's tasks, the backup jobs);
    without it they are built from the life stage and completed years alone.
    """
    context = context or MilestoneContext(life_stage, college_years_completed)
    return [draft.trail(build_milestones(draft.stage_specs, context))
            for draft in build_drafts(level, training, life_stage, college_years_completed,
                                      override, living, custom_tuition)]


def easiest(trails: list[Trail]) -> Trail:
    """The least demanding trail: lowest ``effort_rank``; on a tie the one with less school
    left, then the standard route."""
    def school_left(trail: Trail) -> float:
        return sum(stage.years.high for stage in trail.stages if stage.kind == "school")
    return min(trails, key=lambda trail: (trail.effort_rank, school_left(trail),
                                          ORDER[trail.rating]))


def assumptions(life_stage: str, college_years_completed: int | None, trails: list[Trail],
                override: dict | None, living: str = "campus",
                custom_tuition: int | None = None) -> list[str]:
    """Plain statements of what the trail numbers assume, shown under the trail map."""
    completed = default_completed(life_stage, college_years_completed)
    data = load_costs()
    lines = []
    if college_years_completed is None and life_stage == "graduate_or_professional":
        lines.append("We assumed you already hold a bachelor's degree. Tell us your completed "
                     "college years if that is not right.")
    elif college_years_completed is None:
        lines.append("We assumed no college credit yet. Add your completed college years to "
                     "shorten the trails.")
    elif completed > 0:
        lines.append(f"Your {completed} completed college year{'s' if completed != 1 else ''} "
                     "shorten the undergraduate stages. We cannot see what you studied: "
                     "whether every credit counts toward this route is up to the school, so "
                     "confirm with its admissions or transfer office.")
    if completed > 4:
        lines.append("Years beyond a bachelor's degree are not subtracted from graduate stages, "
                     "because we cannot tell what they counted toward.")
    if life_stage == "high_school":
        lines.append("Trails start after high school graduation or an equivalent.")
    lines.append("The first paycheck is counted from the first paid work in the field, "
                 "including a paid residency or apprenticeship. Where that pay is a trainee's, "
                 "the years to full pay are given as well.")
    if any(stage.kind == "application" for trail in trails for stage in trail.stages):
        lines.append("Application steps add time only when you have not applied yet and the "
                     "stage they normally overlap is already behind you. We assume you are "
                     "admitted on your first application.")
    lines.append(f"Prices are {data['year']} averages from {data['source']['name']}. "
                 + data["notes"]["sticker"])
    lines.append(data["notes"]["home"] if living == "home" else data["notes"]["living"])
    if custom_tuition is not None:
        lines.append(f"The \"{data['study_labels'][MY_SCHOOL]}\" row prices undergraduate years "
                     f"at ${custom_tuition:,} a year, the figure you gave. Check it against "
                     "your school's published tuition and fees.")
    lines.append("Tuition is counted by credits, so a lighter load costs about the same tuition "
                 "but adds years of living costs and delays the first paycheck.")
    if any(trail.generic for trail in trails):
        lines.append(GENERIC_LABEL)
    if override:
        lines.append("Licence, exam and apprenticeship steps for this job were written by the "
                     "CareerQuest team from widely published rules. They vary by state and "
                     "change: confirm with your state board and the program.")
        lines.extend(override.get("assumptions", []))
    return lines
