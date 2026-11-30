"""Assemble the trail map for one occupation: card, trails, higher runs, assumptions, sources."""

from __future__ import annotations

from app.pathways import salary
from app.pathways.cards import build_card
from app.pathways.trails import assumptions, build_trails, load_costs, override_for
from app.repositories.careers import CareerRepository
from app.schemas.career import DataSource
from app.schemas.pathways import DestinationCard, TrailsResponse

MAX_HIGHER_RUNS = 3


def _higher_runs(repo: CareerRepository, card: DestinationCard, target: int | None,
                 growth: float | None) -> list[DestinationCard]:
    """Up to three related occupations whose median pay meets a target this job rarely pays."""
    if not target or card.salary_check is None \
            or card.salary_check.status not in salary.HIGH_STATUSES:
        return []
    socs = repo.related_with_pay(card.soc, target, MAX_HIGHER_RUNS)
    facts = repo.facts(socs)
    return [build_card(facts[soc], target, None, growth) for soc in socs if soc in facts]


def trail_plan(repo: CareerRepository, soc: str, life_stage: str,
               college_years_completed: int | None = None, target_salary: int | None = None,
               living: str = "campus", custom_tuition: int | None = None
               ) -> TrailsResponse | None:
    """Everything the trail map shows for ``soc``, or None when the code is unknown.

    ``living`` ("campus" or "home") and ``custom_tuition`` (the student's own school's yearly
    tuition) only change how the trails are priced.
    """
    facts = repo.facts([soc]).get(soc)
    if facts is None:
        return None
    _, growth = repo.all_occupations()
    card = build_card(facts, target_salary, None, growth)
    override = override_for(soc)
    training = facts.outlook.training if facts.outlook else ""
    trails = build_trails(card.education.level, training, life_stage, college_years_completed,
                          override, living, custom_tuition)
    notes = assumptions(life_stage, college_years_completed, trails, override, living,
                        custom_tuition)
    if card.education.source == "job_zone":
        notes.insert(0, "BLS lists no entry education for this job, so the trails use its "
                        "O*NET job zone. Treat them as a rough guide.")
    if card.pay is None:
        notes.append("We have no pay data for this job yet.")
    elif card.pay.source == "postings":
        notes.append("Pay comes from posted salaries in job listings, not from BLS.")
    if card.salary_check is not None:
        notes.append(salary.EVERYONE)

    sources: list[DataSource] = [repo.source()]
    bls = repo.outlook_source()
    if bls is not None and facts.outlook is not None:
        sources.append(bls)
    if card.pay is not None and card.pay.source == "postings":
        postings = repo.postings_source()
        if postings is not None:
            sources.append(postings)
    sources.append(DataSource(**load_costs()["source"]))
    return TrailsResponse(
        occupation=card, trails=trails,
        higher_runs=_higher_runs(repo, card, target_salary, growth),
        assumptions=notes, sources=sources,
    )
