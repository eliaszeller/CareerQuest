"""Assemble the trail map for one occupation: card, trails, higher runs, assumptions, sources."""

from __future__ import annotations

from app.pathways import salary
from app.pathways.cards import build_card, education_rank, entry_education
from app.pathways.guidance import guidance_note, majors_for
from app.pathways.milestones import MilestoneContext
from app.pathways.trails import (
    assumptions,
    build_trails,
    load_costs,
    override_for,
    route_family,
)
from app.repositories.careers import CareerRepository
from app.schemas.career import DataSource
from app.schemas.pathways import About, DestinationCard, TrailsResponse

MAX_HIGHER_RUNS = 3
MAX_FALLBACKS = 2
MAX_TASKS = 5
# Credits a term that a trail's colour stands for, on the generic paced degrees only.
PACE_CREDITS = {"green": 12, "blue": 15, "black": 18}
PACED_LEVELS = ("associate", "bachelors")


def credit_pace(repo: CareerRepository, soc: str, trail_rating: str | None) -> int | None:
    """Credits a term the student's trail assumes, or None when its colour is not a pace.

    Only the generic associate and bachelor's trails are paced by colour. A hand-written
    route (the nursing ADN is green because it is a smaller first step), a job-first route
    or a graduate route has no credit pace to hold a term's load against.
    """
    if not trail_rating:
        return None
    facts = repo.facts([soc]).get(soc)
    override = override_for(soc)
    if facts is None or (override and override.get("trails")):
        return None
    if entry_education(facts).level not in PACED_LEVELS:
        return None
    return PACE_CREDITS[trail_rating]


def _higher_runs(repo: CareerRepository, card: DestinationCard, target: int | None,
                 growth: float | None) -> list[DestinationCard]:
    """Up to three related occupations whose median pay meets a target this job rarely pays."""
    if not target or card.salary_check is None \
            or card.salary_check.status not in salary.HIGH_STATUSES:
        return []
    socs = repo.related_with_pay(card.soc, target, MAX_HIGHER_RUNS)
    facts = repo.facts(socs)
    return [build_card(facts[soc], target, None, growth) for soc in socs if soc in facts]


def fallbacks(repo: CareerRepository, card: DestinationCard, growth: float | None
              ) -> list[DestinationCard]:
    """"If this doesn't work out": up to two related occupations, closest first, whose entry
    education is the same as this job's or lower. An occupation that follows the very same
    route (another physician specialty, another grade of teacher) is not a backup, because
    whatever blocked this route blocks that one too."""
    ceiling = education_rank(card.education.level)
    family = route_family(card.soc)
    related = [soc for soc in repo.related_socs(card.soc, 20)
               if soc != card.soc and route_family(soc) != family]
    facts = repo.facts(related)
    picked: list[DestinationCard] = []
    for soc in related:
        if soc not in facts:
            continue
        other = build_card(facts[soc], None, None, growth)
        if education_rank(other.education.level) <= ceiling:
            picked.append(other)
        if len(picked) == MAX_FALLBACKS:
            break
    return picked


def about_job(repo: CareerRepository, card: DestinationCard, growth: float | None) -> About:
    """The collapsed "About this job" panel: tasks, majors and backups."""
    return About(tasks=repo.tasks(card.soc, MAX_TASKS),
                 majors=majors_for(card.soc, card.education.level),
                 fallbacks=fallbacks(repo, card, growth), guidance_note=guidance_note())


def trail_plan(repo: CareerRepository, soc: str, life_stage: str,
               college_years_completed: int | None = None, target_salary: int | None = None,
               living: str = "campus", custom_tuition: int | None = None,
               grade: int | None = None) -> TrailsResponse | None:
    """Everything the trail map shows for ``soc``, or None when the code is unknown.

    ``living`` ("campus" or "home") and ``custom_tuition`` (the student's own school's yearly
    tuition) only change how the trails are priced. ``grade`` (9 to 12, high school) only
    changes the wording and timing of milestones.
    """
    facts = repo.facts([soc]).get(soc)
    if facts is None:
        return None
    _, growth = repo.all_occupations()
    card = build_card(facts, target_salary, None, growth)
    override = override_for(soc)
    training = facts.outlook.training if facts.outlook else ""
    about = about_job(repo, card, growth)
    context = MilestoneContext(
        life_stage=life_stage, college_years_completed=college_years_completed,
        grade=grade if life_stage == "high_school" else None, soc=soc,
        tasks=tuple(about.tasks), fallbacks=tuple(other.title for other in about.fallbacks))
    trails = build_trails(card.education.level, training, life_stage, college_years_completed,
                          override, living, custom_tuition, context)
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
        assumptions=notes, sources=sources, about=about,
    )
