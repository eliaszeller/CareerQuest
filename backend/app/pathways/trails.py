"""Build the trails to one occupation. Deterministic: same inputs, same trails.

A trail's rating (green, blue, black) describes pace and competitiveness only. Cost never
decides the colour: every trail is priced under all four "where you study" options instead.

Trails come from generic templates keyed by the entry education level, or from the
hand-written overrides in ``data/route_overrides.v1.json`` for occupations where the generic
answer would be wrong (licensed jobs, apprenticeship trades). Generic trails are flagged so
the UI can say "typical route for jobs at this education level".

Each stage is a small dict ("spec") until the end, when it becomes a ``Stage``:

    kind, label, years [low, high]   what the student sees
    fte [low, high]                  full-time years of tuition (defaults to ``years``); a
                                     part-time route takes more calendar years, not more credits
    cost                             undergrad | two_year | certificate | masters |
                                     professional | doctoral (omit when nothing is charged)
    prior                            true when college years already completed shorten it
    min_years [low, high]            floor after that subtraction (clinical or licence years)
    transfer                         false when the stage cannot begin at a community college
    paid, in_field                   in_field marks the first real paycheck in the occupation
    living                           count room and board (default: unpaid school stages)
"""

from __future__ import annotations

import json
from copy import deepcopy
from functools import lru_cache
from pathlib import Path

from app.schemas.pathways import Money, Stage, Trail, TrailCost, Years

DATA = Path(__file__).resolve().parents[1] / "data"
RATINGS = ("green", "blue", "black")
STUDY_OPTIONS = ("community_college_start", "public_in_state", "public_out_of_state",
                 "private_nonprofit")
ESTIMATE_BUCKETS = ("certificate", "masters", "professional", "doctoral")
STATE_RULE = "Rules vary by state: confirm with your state board."
GENERIC_LABEL = "Typical route for jobs at this education level. Check the specifics for this job."

WORKLOAD = {
    "green": "About 12 credits a term: a lighter load that leaves room for a job.",
    "blue": "About 15 credits a term: the standard full-time load.",
    "black": "About 18 credits a term, plus summer terms or credit you have already earned.",
}
APPLY = {"kind": "work", "label": "Apply for entry-level jobs in this field",
         "years": [0, 0.25], "paid": False}
ALREADY_QUALIFIED = {
    "name": "You already have the schooling for this",
    "tagline": "Your completed college years cover the degree this job usually asks for.",
    "workload": "No more required school on this route: the work is the job search.",
    "pros": ["No further tuition on this route", "You can start applying now"],
    "cons": ["Employers may still look for experience, a portfolio or a specific major"],
    "best_for": "Anyone who already holds the degree this job usually asks for.",
}


@lru_cache(maxsize=1)
def load_costs() -> dict:
    return json.loads((DATA / "education_costs.v1.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_overrides() -> dict[str, dict]:
    """Overrides keyed by six-digit SOC, with ``same_as`` entries resolved."""
    raw = json.loads((DATA / "route_overrides.v1.json").read_text(encoding="utf-8"))["occupations"]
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


def default_completed(life_stage: str, completed: int | None) -> int:
    """College years already done. Graduate-stage students are assumed to hold a bachelor's."""
    if completed is not None:
        return max(0, min(8, completed))
    return 4 if life_stage == "graduate_or_professional" else 0


# --- generic templates -------------------------------------------------------------------


def _training_stage(training: str) -> dict | None:
    """The BLS on-the-job training category as a paid stage in the field."""
    low = (training or "").casefold()
    if "short-term" in low:
        return {"kind": "training", "label": "On-the-job training (about a month or less)",
                "years": [0, 0.1], "paid": True, "in_field": True}
    if "moderate-term" in low:
        return {"kind": "training", "label": "On-the-job training (one month to a year)",
                "years": [0.1, 1], "paid": True, "in_field": True}
    if "long-term" in low:
        return {"kind": "training", "label": "On-the-job training (more than a year)",
                "years": [1, 2], "paid": True, "in_field": True}
    if "apprentice" in low:
        return {"kind": "training", "label": "Learn on the job as a helper or trainee",
                "years": [1, 4], "paid": True, "in_field": True,
                "note": "Length varies by employer and trade."}
    if "internship" in low or "residency" in low:
        return {"kind": "training", "label": "Supervised internship or residency",
                "years": [1, 3], "paid": True, "in_field": True,
                "note": "Usually paid, often below full pay. Length varies by field."}
    return None


def _school(label: str, years: list[float], cost: str, fte: list[float] | None = None,
            prior: bool = True, **extra) -> dict:
    return {"kind": "school", "label": label, "years": years, "fte": fte or years, "cost": cost,
            "paid": False, "prior": prior, **extra}


def _trail(rating: str, name: str, tagline: str, stages: list[dict], pros: list[str],
           cons: list[str], best_for: str, workload: str | None = None, **extra) -> dict:
    return {"rating": rating, "name": name, "tagline": tagline, "stages": stages, "pros": pros,
            "cons": cons, "best_for": best_for, "workload": workload or WORKLOAD[rating], **extra}


GREEN_PROS = ["Room for a job or family commitments", "A hard semester does less damage"]
GREEN_CONS = ["More years of living costs", "A later first paycheck in the field"]
BLUE_PROS = ["The route most programs are designed around", "Aid and scholarships usually "
             "assume full-time study"]
BLUE_CONS = ["Little time for paid work during terms"]
BLACK_PROS = ["Earlier first paycheck in the field", "Fewer years of living costs"]
BLACK_CONS = ["Little slack: one bad term can undo the time saved",
              "Not every school offers or allows it"]


def _bachelors(rating: str) -> dict:
    return {
        "green": _school("Bachelor's degree at a lighter load", [5, 5], "undergrad", [4, 4]),
        "blue": _school("Bachelor's degree, full-time", [4, 4], "undergrad"),
        "black": _school("Bachelor's degree, accelerated", [3, 3.5], "undergrad", [3.5, 4],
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
                   ["Paid from the first day", "No tuition"],
                   ["Starting pay is usually the lowest for the job",
                    "Progress depends on what the employer teaches you"],
                   "Anyone who needs to earn right away.",
                   "A full-time job: you learn while you work."),
            _trail("blue", "Short certificate first", "A short course, then apply.",
                   [_school("Short certificate or course in the field", [0.25, 1], "certificate",
                            prior=False), dict(APPLY), *after],
                   ["Shows employers you know the basics", "Can lead to a better first job"],
                   ["Tuition before any paycheck", "Not every employer asks for it"],
                   "Anyone who wants some training before applying.",
                   "A few months to a year of classes, often possible alongside a job."),
        ]
        if "apprentice" in (training or "").casefold():
            trails.append(_trail(
                "black", "Registered apprenticeship", "Competitive entry, paid from the start.",
                [{"kind": "training", "label": "Apply for a registered apprenticeship",
                  "years": [0, 0.5], "paid": False,
                  "note": "Entry is competitive and may include an aptitude test."},
                 {"kind": "training", "label": "Registered apprenticeship: paid work plus classes",
                  "years": [1, 6], "paid": True, "in_field": True,
                  "note": "Length varies by trade."}],
                ["Paid while you train", "Ends in a recognised credential"],
                ["Competitive to get into", "A multi-year commitment to one employer or sponsor"],
                "Anyone ready to commit to the trade and compete for a place.",
                "Full-time paid work plus required classes."))
        return trails

    if level in ("certificate", "some_college"):
        some = level == "some_college"
        label = "College courses in the field" if some else "Certificate program"
        return [
            _trail("green", "Part-time while working", "Study around a job.",
                   [_school(f"{label}, part-time", [1, 2], "certificate", [0.5, 1], prior=some,
                            living=False), dict(APPLY), *after],
                   ["Keep earning while you study", "A hard term does less damage"],
                   ["Takes about twice as long", "A later first paycheck in the field"],
                   "Anyone who cannot stop working to study.",
                   "A few classes a term alongside a job."),
            _trail("blue", "Full-time certificate" if not some else "Full-time courses",
                   "The standard route.",
                   [_school(f"{label}, full-time", [0.5, 1], "certificate", prior=some),
                    dict(APPLY), *after],
                   ["The quickest way through the program"],
                   ["Little time for paid work while enrolled"],
                   "Anyone who can study full-time for a year or less.",
                   "A full-time class schedule."),
        ]

    if level == "associate":
        return [
            _trail("green", "Part-time, about 3 years", "An associate degree at a lighter load.",
                   [_school("Associate degree, part-time", [3, 3], "two_year", [2, 2]), *after],
                   GREEN_PROS, GREEN_CONS, "Anyone balancing school with a job or family."),
            _trail("blue", "Full-time, 2 years", "The standard associate degree.",
                   [_school("Associate degree, full-time", [2, 2], "two_year"), *after],
                   BLUE_PROS, BLUE_CONS, "Anyone who can study full-time."),
            _trail("black", "Accelerated, about 1.5 years", "Summer terms shorten the degree.",
                   [_school("Associate degree with summer terms", [1.5, 1.5], "two_year", [2, 2]),
                    *after],
                   BLACK_PROS, BLACK_CONS, "Anyone who can study year-round."),
        ]

    if level == "bachelors":
        return [
            _trail("green", "Lighter load, about 5 years", "A bachelor's degree with breathing "
                   "room.", [_bachelors("green"), *after], GREEN_PROS, GREEN_CONS,
                   "Anyone balancing school with a job or family."),
            _trail("blue", "Full-time, 4 years", "The standard bachelor's degree.",
                   [_bachelors("blue"), *after], BLUE_PROS, BLUE_CONS,
                   "Anyone who can study full-time."),
            _trail("black", "Accelerated, 3 to 3.5 years", "Finish early with summer terms or "
                   "earned credit.", [_bachelors("black"), *after], BLACK_PROS, BLACK_CONS,
                   "Anyone arriving with credit or willing to study year-round."),
        ]

    if level == "masters":
        return [
            _trail("green", "Work, then a part-time master's", "A bachelor's degree, a job, then "
                   "graduate study around work.",
                   [_bachelors("blue"),
                    {"kind": "work", "label": "Work in a related job", "years": [1, 3],
                     "paid": True},
                    _school("Master's degree, part-time while working", [2, 3], "masters", [1, 2],
                            prior=False, living=False), *after],
                   ["You earn while you study", "Some employers help pay for the degree"],
                   ["The longest route", "Study on top of a job is tiring"],
                   "Anyone who wants to earn before, and during, graduate school.",
                   "Full-time undergraduate study, then evening or weekend classes beside a job."),
            _trail("blue", "Full-time master's", "A bachelor's degree, then graduate school.",
                   [_bachelors("blue"),
                    _school("Master's degree, full-time", [1, 2], "masters", prior=False), *after],
                   BLUE_PROS, ["Graduate tuition on top of the bachelor's degree",
                               "Little time for paid work"],
                   "Anyone who can keep studying full-time after the bachelor's degree."),
            _trail("black", "Combined 4+1, where offered", "Bachelor's and master's in one "
                   "five-year program.",
                   [_bachelors("blue"),
                    _school("Master's year of a combined 4+1 program", [1, 1], "masters",
                            prior=False,
                            note="Only some schools offer this, and you usually apply during "
                                 "the bachelor's degree.")],
                   ["A year faster than the usual route", "One application, one school"],
                   ["Graduate-level classes during the bachelor's degree",
                    "Offered by some schools and programs only"],
                   "Strong students whose school offers a combined program.",
                   "A full load with graduate classes in the final undergraduate year.",
                   max_completed=3),
        ]

    # doctoral_professional
    program = "Doctoral or professional program"
    varies = "Length varies by field: ask programs for their usual time to finish."
    return [
        _trail("green", "A working gap, then the program", "A bachelor's degree, time in work, "
               "then the program.",
               [_bachelors("blue"),
                {"kind": "work", "label": "Work, save or strengthen your application",
                 "years": [1, 2], "paid": True},
                _school(program, [3, 7], "doctoral", prior=False, note=varies), *after],
               ["Time to save and to be sure of the choice",
                "Work experience can strengthen an application"],
               ["The longest route to the first paycheck in the field"],
               "Anyone who wants experience or savings before a long program.",
               "Full-time study with a break for work in the middle."),
        _trail("blue", "Straight through", "A bachelor's degree, then the program.",
               [_bachelors("blue"), _school(program, [3, 7], "doctoral", prior=False, note=varies),
                *after],
               ["The standard route", "No gap in study habits"],
               ["Many years of school in a row", "Admission is selective"],
               "Anyone sure of the goal and ready to keep studying."),
        _trail("black", "Combined or accelerated program, where offered", "Competitive programs "
               "that shorten the bachelor's stage.",
               [_school("Bachelor's stage of a combined program", [3, 3], "undergrad",
                        transfer=False),
                _school(program, [3, 7], "doctoral", prior=False, note=varies), *after],
               ["About a year faster", "A place in the program is settled early"],
               ["Very competitive entry", "Offered by some schools and fields only"],
               "Top students who are certain of the field early.",
               "A heavy load from the first year.", max_completed=2),
    ]


# --- turning specs into trails -----------------------------------------------------------


def _pair(value) -> tuple[float, float]:
    low, high = (value[0], value[1]) if isinstance(value, (list, tuple)) else (value, value)
    return float(low), float(max(low, high))


def _apply_prior(stages: list[dict], completed: float) -> list[dict]:
    """Shorten "prior" stages by college years already completed; drop the ones fully covered.

    Each kept stage gains ``done``: the undergraduate years that came before it, which the
    community-college-start pricing needs.
    """
    credit = float(completed)
    undergrad_done = 0.0
    result = []
    for spec in stages:
        stage = dict(spec)
        low, high = _pair(stage["years"])
        fte_low, fte_high = _pair(stage.get("fte", stage["years"]))
        used = 0.0
        if stage.get("prior") and credit > 0 and fte_high > 0:
            used = min(credit, fte_high)
            credit -= used
            share = (fte_high - used) / fte_high
            low, high, fte_low, fte_high = (round(v * share, 2)
                                            for v in (low, high, fte_low, fte_high))
            if "min_years" in stage:
                floor_low, floor_high = _pair(stage["min_years"])
                low, fte_low = max(low, floor_low), max(fte_low, floor_low)
                high, fte_high = max(high, floor_high), max(fte_high, floor_high)
        # A non-prior undergraduate stage (clinical years, an accelerated second degree) cannot
        # be taken at a community college, so it is never priced as one.
        stage["done"] = undergrad_done + used if stage.get("prior") else 99.0
        if stage.get("cost") == "undergrad":
            undergrad_done += used + fte_high
        if stage.get("prior") and high <= 0:
            continue
        stage["years"], stage["fte"] = [low, high], [fte_low, fte_high]
        result.append(stage)
    return result


def _years_to_start(stages: list[dict]) -> Years:
    """Years before the first paycheck in the field (every stage, if none is marked)."""
    low = high = 0.0
    for stage in stages:
        if stage.get("in_field"):
            break
        low += stage["years"][0]
        high += stage["years"][1]
    return Years(low=round(low, 2), high=round(high, 2))


def _tens(value: float) -> int:
    return int(round(value / 10.0)) * 10


def _costs(stages: list[dict]) -> list[TrailCost]:
    """Price the trail under each study option. Tuition follows credits; living follows time."""
    data = load_costs()
    price = data["tuition_per_year"]
    board = data["room_and_board_per_year"]
    notes = data["notes"]
    rows = []
    for study in STUDY_OPTIONS:
        tuition = [0.0, 0.0]
        living = [0.0, 0.0]
        used: list[str] = []

        def note(key: str, used: list[str] = used) -> None:
            if key not in used:
                used.append(key)

        for stage in stages:
            bucket = stage.get("cost")
            years = stage["years"]
            fte = stage["fte"]
            counts_living = stage.get("living", stage["kind"] == "school" and not stage["paid"])
            home_years = [0.0, 0.0]  # calendar years at community college, not counted
            if bucket == "undergrad":
                for i in (0, 1):
                    at_college = 0.0
                    if study == "community_college_start":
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
                    if fte[i] > 0:
                        home_years[i] = years[i] * at_college / fte[i]
            elif bucket == "two_year":
                note("two_year")
                for i in (0, 1):
                    tuition[i] += fte[i] * price["community_college"]
                    if study == "community_college_start":
                        home_years[i] = years[i]
            elif bucket in ESTIMATE_BUCKETS:
                note("estimate")
                estimate = data["estimates_per_year"][bucket]
                tuition[0] += fte[0] * estimate["low"]
                tuition[1] += fte[1] * estimate["high"]
            if counts_living:
                for i in (0, 1):
                    living[i] += max(0.0, years[i] - home_years[i]) * board
                if home_years[1] > 0:
                    note("community_college_years")
        has_school = any(stage.get("cost") for stage in stages)
        if not has_school:
            used.append("earning")
        else:
            used.insert(0, "sticker")
        rows.append(TrailCost(
            study=study, label=data["study_labels"][study],
            tuition=Money(low=_tens(tuition[0]), high=_tens(max(tuition))),
            living=Money(low=_tens(living[0]), high=_tens(max(living))),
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


def _build(spec: dict, completed: int, generic: bool, templated: bool = True) -> Trail | None:
    """One trail from a spec. ``templated`` specs come from the generic table, whose names
    describe the degree pace and stop making sense once the degree is already done."""
    if completed < spec.get("min_completed", 0) or completed > spec.get("max_completed", 8):
        return None
    stages = _apply_prior(spec["stages"], completed)
    text = spec
    schooling_left = any(stage["kind"] == "school" for stage in stages)
    had_schooling = any(stage["kind"] == "school" for stage in spec["stages"])
    if not stages:
        stages = [dict(APPLY, fte=[0, 0], done=0.0,
                       note="You already have the schooling this route asks for.")]
    if had_schooling and not schooling_left and templated:
        text = {**spec, **ALREADY_QUALIFIED}
    return Trail(
        id=spec["rating"], rating=spec["rating"], name=text["name"], tagline=text["tagline"],
        generic=generic, stages=[_stage(stage) for stage in stages],
        years_to_start=_years_to_start(stages), workload=text["workload"],
        pros=list(text["pros"]), cons=list(text["cons"]), best_for=text["best_for"],
        costs=_costs(stages),
    )


def _signature(trail: Trail) -> tuple:
    return tuple((s.kind, s.label, s.years.low, s.years.high, s.paid) for s in trail.stages)


def build_trails(level: str, training: str = "", life_stage: str = "college",
                 college_years_completed: int | None = None, override: dict | None = None
                 ) -> list[Trail]:
    """Trails for one occupation, ordered green, blue, black. Always at least one.

    ``override`` is that occupation's entry from the overrides file. With ``trails`` it
    replaces the generic templates; with ``append_stages`` it adds licence, exam or
    experience stages to the end of each generic trail.
    """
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

    built = [trail for trail in (_build(spec, completed, generic, templated) for spec in specs)
             if trail]
    if not built:
        # Every trail was ruled out by min/max completed years: fall back to the generic
        # templates for this level rather than return nothing.
        built = [trail for trail in (_build(spec, completed, True)
                                     for spec in generic_specs(level, training)) if trail]
    # Duplicates appear when completed years erase what made the paces differ. Keep the
    # standard (blue) one first, then green, then black.
    kept: dict[tuple, Trail] = {}
    for rating in ("blue", "green", "black"):
        for trail in built:
            if trail.rating == rating:
                kept.setdefault(_signature(trail), trail)
    unique = {trail.rating: trail for trail in kept.values()}
    return [unique[rating] for rating in RATINGS if rating in unique]


def assumptions(life_stage: str, college_years_completed: int | None, trails: list[Trail],
                override: dict | None) -> list[str]:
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
                     "shorten the undergraduate stages. Whether every credit transfers is up to "
                     "the school: confirm with its admissions or transfer office.")
    if completed > 4:
        lines.append("Years beyond a bachelor's degree are not subtracted from graduate stages, "
                     "because we cannot tell what they counted toward.")
    if life_stage == "high_school":
        lines.append("Trails start after high school graduation or an equivalent.")
    lines.append(f"Prices are {data['year']} averages from {data['source']['name']}. "
                 + data["notes"]["sticker"])
    lines.append(data["notes"]["living"])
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
