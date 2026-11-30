"""Where a target salary sits in an occupation's pay range.

Percentiles describe everyone working in the job in one year, from new starters to
veterans. They are not career stages, and every note says so.
"""

from __future__ import annotations

from app.schemas.pathways import Pay, SalaryCheck

EVERYONE = ("Percentiles describe everyone in the job, from new starters to people with "
            "decades of experience. They are not career stages.")
# Statuses that trigger a look at better-paid related occupations ("higher runs").
HIGH_STATUSES = ("top_tenth", "beyond")


def money(value: float) -> str:
    return f"${round(value):,}"


def _source(pay: Pay) -> str:
    if pay.source == "postings":
        return "posted salaries in job listings"
    return f"BLS {pay.year} national pay" if pay.year else "BLS national pay"


def check(pay: Pay | None, target: int) -> SalaryCheck:
    """Compare ``target`` with the pay ladder.

    At or below the 25th percentile is "lower"; up to the median "typical"; up to the 75th
    "above_typical"; up to the 90th "top_tenth"; above that "beyond". When a percentile we
    would need is missing, or sits at BLS's reporting cap, the note says what cannot be told
    instead of guessing.
    """
    if pay is None or pay.median is None:
        return SalaryCheck(status="unknown",
                           note="We have no pay data for this job yet, so we cannot place "
                                f"your {money(target)} target.")
    goal = money(target)
    source = _source(pay)
    known = [v for v in (pay.p10, pay.p25, pay.median, pay.p75, pay.p90) if v is not None]
    cap = max(known) if pay.top_coded else None
    if cap is not None and target > cap:
        return SalaryCheck(
            status="unknown",
            note=f"BLS does not publish pay above {money(cap)} for this job, only that it is "
                 f"at least that much. Your {goal} target is above that line, so we cannot "
                 "say how common it is.")

    def at_least(value: int) -> str:
        return f"at least {money(value)}" if cap is not None and value >= cap else money(value)

    if pay.p25 is not None and target <= pay.p25:
        status, text = "lower", (f"Your {goal} target is within the lower range for this job: "
                                 f"at or below the 25th percentile ({at_least(pay.p25)}).")
    elif target <= pay.median:
        status, text = "typical", (f"Your {goal} target is typical for this job: at or below "
                                   f"the median ({at_least(pay.median)}).")
    elif pay.p75 is None:
        status, text = "above_typical", (
            f"Your {goal} target is above the median ({money(pay.median)}). We do not have the "
            "upper pay range for this job, so we cannot say how far above typical it is.")
    elif target <= pay.p75:
        status, text = "above_typical", (f"Your {goal} target is above typical for this job: "
                                         f"between the median ({money(pay.median)}) and the "
                                         f"75th percentile ({at_least(pay.p75)}).")
    elif pay.p90 is None:
        status, text = "above_typical", (
            f"Your {goal} target is above the 75th percentile ({money(pay.p75)}). We do not "
            "have the top of the pay range for this job, so we cannot say how rare that is.")
    elif target <= pay.p90:
        capped = cap is not None and pay.p90 >= cap
        top = at_least(pay.p90) if capped else f"{money(pay.p90)} or more"
        status, text = "top_tenth", (f"Your {goal} target is in top-tenth territory: above the "
                                     f"75th percentile ({money(pay.p75)}). Only the best-paid "
                                     f"tenth earn {top}.")
    else:
        status, text = "beyond", (f"Your {goal} target is beyond the usual range for this job: "
                                  f"above the 90th percentile ({money(pay.p90)}).")
    return SalaryCheck(status=status, note=f"{text} Based on {source}. {EVERYONE}")
