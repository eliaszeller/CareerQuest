"""Turn an occupation's stored facts into a destination card."""

from __future__ import annotations

import re

from app.careers.outlook import education_level
from app.pathways import salary
from app.pathways.trails import override_for
from app.repositories.careers import OccupationFacts
from app.schemas.pathways import DestinationCard, Education, Fit, Outlook, Pay

EDUCATION_ORDER = ("none", "high_school", "certificate", "some_college", "associate",
                   "bachelors", "masters", "doctoral_professional")
# O*NET job zone → entry education, used only when BLS has no row for the occupation.
JOB_ZONE_EDUCATION = {
    1: ("high_school", "High school diploma or less (O*NET job zone 1)"),
    2: ("high_school", "High school diploma (O*NET job zone 2)"),
    3: ("associate", "Associate degree or vocational training (O*NET job zone 3)"),
    4: ("bachelors", "Bachelor's degree (O*NET job zone 4)"),
    5: ("masters", "Graduate degree, varies by job (O*NET job zone 5)"),
}
UNKNOWN_EDUCATION = ("high_school", "Not listed: check the requirements for this job")


def education_rank(level: str) -> int:
    return EDUCATION_ORDER.index(level)


def entry_education(facts: OccupationFacts) -> Education:
    """Entry education: our override, then BLS, then the O*NET job zone."""
    override = override_for(facts.soc)
    if override and override.get("education"):
        return Education(level=override["education"]["level"],
                         label=override["education"]["label"], source="override")
    if facts.outlook is not None:
        level = education_level(facts.outlook.education)
        if level is not None:
            return Education(level=level, label=facts.outlook.education, source="bls")
    level, label = JOB_ZONE_EDUCATION.get(facts.job_zone or 0, UNKNOWN_EDUCATION)
    return Education(level=level, label=label, source="job_zone")


def pay_for(facts: OccupationFacts) -> Pay | None:
    """BLS pay when we have it, otherwise posted salaries, otherwise nothing."""
    row = facts.outlook
    if row is not None and row.median is not None:
        return Pay(p10=row.p10, p25=row.p25, median=row.median, p75=row.p75, p90=row.p90,
                   top_coded=row.top_coded, source="bls", year=row.wage_year)
    if facts.postings_pay is not None:
        p25, median, p75 = (round(value) for value in facts.postings_pay)
        return Pay(p25=p25, median=median, p75=p75, top_coded=False, source="postings")
    return None


def outlook_for(facts: OccupationFacts, average_growth: float | None = None) -> Outlook | None:
    row = facts.outlook
    if row is None or row.growth_pct is None or row.annual_openings is None:
        return None
    growth = row.growth_pct
    if growth <= -1:
        word = "Shrinking"
    elif growth < 1:
        word = "Little change"
    elif average_growth is None:
        word = "Growing"
    elif growth >= average_growth + 3:
        word = "Growing faster than average"
    elif growth <= average_growth - 2:
        word = "Growing slower than average"
    else:
        word = "Growing about as fast as average"
    label = (f"{word}: {growth:+.1f}% projected over ten years, about "
             f"{row.annual_openings:,} openings a year (BLS)")
    return Outlook(growth_pct=growth, annual_openings=row.annual_openings, label=label)


def summary(description: str, limit: int = 220) -> str:
    """The first sentence of the O*NET description, trimmed."""
    text = " ".join(description.split())
    first = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0]
    if len(first) <= limit:
        return first
    return first[:limit - 1].rsplit(" ", 1)[0] + "…"


def build_card(facts: OccupationFacts, target_salary: int | None = None,
               fit: Fit | None = None, average_growth: float | None = None) -> DestinationCard:
    pay = pay_for(facts)
    return DestinationCard(
        soc=facts.soc, title=facts.title, summary=summary(facts.description),
        education=entry_education(facts), pay=pay,
        outlook=outlook_for(facts, average_growth),
        fit=fit or Fit(score=0, reasons=[]),
        salary_check=salary.check(pay, target_salary) if target_salary else None,
    )
