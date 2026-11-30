"""Rank destination cards from whatever the student has told us so far.

Signals, strongest first: a title search, a browse field, the wording of their profile, and
their survey scores. Every reason shown on a card is in words and names the signal behind it.
With no signal at all the list is a general one (decent pay, many openings) and says so.

The title search matches whole words in titles and alternate titles (so "RN" finds nurses and
never "Electricians"). A job the student searched for that needs more schooling than the
limit they set is still returned, flagged ``over_limit``, rather than reported as "no
matches". Every empty result says which filter emptied it.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from app.careers.families import FIELD_SOC_PREFIXES, fields_for
from app.pathways import salary
from app.pathways.cards import build_card, education_rank, entry_education
from app.repositories.careers import CareerRepository, OccupationFacts, TitleMatch, title_words
from app.schemas.pathways import DestinationCard, DestinationsRequest, DestinationsResponse, Fit

Matcher = Callable[[str, Path, int], list[tuple[str, str, float]]]

DEFAULT_LIMIT = 12
# How much each signal counts when it is present. A search is the clearest statement of intent.
WEIGHTS = {"query": 0.5, "profile": 0.35, "field": 0.3, "survey": 0.15}
BEYOND_DEMOTION = 0.6
SURVEY_LEAN = 55  # survey score (0-100) from which we say "your survey leans"
GENERIC_NOTE = ("This is a general list: jobs that need a bachelor's degree or less, pay above "
                "the median for all jobs and have the most openings. Add to your character or "
                "take the survey to make it personal.")
GENERIC_NO_PAY_NOTE = ("This is a general list of jobs that need a bachelor's degree or less. "
                       "Pay and outlook data are not built yet (run scripts/build_bls.py and "
                       "scripts/setup_data.py). Add to your character or take the survey to make "
                       "it personal.")


# How a schooling limit reads in a sentence.
LIMIT_WORDS = {
    "none": "no formal credential", "high_school": "a high school diploma",
    "certificate": "a certificate", "some_college": "some college",
    "associate": "an associate degree", "bachelors": "a bachelor's degree",
    "masters": "a master's degree", "doctoral_professional": "a doctoral or professional degree",
}
TOO_SHORT = "Type at least two letters to search job titles: “{query}” was not used."


def _match_score(match: TitleMatch, index: int) -> float:
    """A whole-title match is certain; the job's own title beats an alternate title."""
    if match.kind == "exact":
        return 1.0
    if match.kind == "title":
        return max(0.6, 0.9 - 0.04 * index)
    return max(0.35, 0.6 - 0.03 * index)


def _match_reason(match: TitleMatch, query: str) -> str:
    if match.matched_title == match.title:
        return f"Matches your search for “{query}”"
    if match.kind == "exact":
        return f"“{match.matched_title}” is another title for this job"
    return f"Also called “{match.matched_title}”, which matches your search for “{query}”"


def _default_matcher(text: str, db_path: Path, top: int) -> list[tuple[str, str, float]]:
    """TF-IDF match of profile wording to occupations; empty when scikit-learn is missing."""
    try:
        from app.services.occupation_match import match_occupations
    except ImportError:
        return []
    return match_occupations(text, db_path, top=top)


def _weight(facts: OccupationFacts) -> float:
    """Median pay x openings: the tie-break and the within-field order."""
    row = facts.outlook
    return float((row.median or 0) * (row.annual_openings or 0)) if row else 0.0


def _allowed(facts: OccupationFacts, max_education: str | None) -> bool:
    if max_education is None:
        return True
    return education_rank(entry_education(facts).level) <= education_rank(max_education)


def _generic(repo: CareerRepository, request: DestinationsRequest, limit: int
             ) -> tuple[list[DestinationCard], str]:
    ceiling = request.max_education or "bachelors"
    if education_rank(ceiling) > education_rank("bachelors"):
        ceiling = "bachelors"
    socs = repo.general_socs(400)
    note = GENERIC_NOTE
    if not socs:
        socs = repo.by_job_zone(4, 400)
        note = GENERIC_NO_PAY_NOTE
    facts = repo.facts(socs)
    _, growth = repo.all_occupations()
    cards = []
    for soc in socs:
        if soc in facts and _allowed(facts[soc], ceiling):
            fit = Fit(score=0, reasons=["General list: not matched to you yet"])
            cards.append(build_card(facts[soc], request.target_salary, fit, growth))
        if len(cards) >= limit:
            break
    if not cards and request.max_education:
        note = ("No job in the general list fits within your schooling limit of "
                f"{LIMIT_WORDS[request.max_education]}. Try raising it, or search for a job "
                "by name.")
    return cards, note


def rank_destinations(repo: CareerRepository, request: DestinationsRequest, db_path: Path,
                      matcher: Matcher = _default_matcher) -> DestinationsResponse:
    limit = request.limit or DEFAULT_LIMIT
    query = " ".join((request.query or "").split())
    # One character cannot be searched. Say so instead of quietly ignoring it.
    prefix = ""
    if len(query) == 1:
        prefix = TOO_SHORT.format(query=query) + " "
        query = ""
    profile = " ".join(part for part in [request.profile_text or "", *request.skills] if part)
    profile = profile.strip()
    survey = {name: score for name, score in (request.survey_scores or {}).items()
              if name in FIELD_SOC_PREFIXES and score > 0}

    if not (query or request.field or profile or survey):
        cards, note = _generic(repo, request, limit)
        return DestinationsResponse(results=cards, generic=True, note=prefix + note,
                                    source=repo.source())

    # --- candidates and per-signal scores, each 0..1 ---
    scores: dict[str, dict[str, float]] = {}

    def add(soc: str, signal: str, value: float) -> None:
        entry = scores.setdefault(soc, {})
        entry[signal] = max(entry.get(signal, 0.0), value)

    matches: dict[str, TitleMatch] = {}
    if query:
        for index, match in enumerate(repo.search_words(query, 30)):
            matches[match.soc] = match
            add(match.soc, "query", _match_score(match, index))
    elif request.field:
        socs = repo.field_socs(request.field, 80)
        for index, soc in enumerate(socs):
            # The field order is already pay x openings; turn the position into a score.
            add(soc, "field", 1.0 - 0.6 * index / max(1, len(socs) - 1))

    profile_scores: dict[str, float] = {}
    if profile:
        # A wide net when it only re-orders search or field results; a short list otherwise.
        matches = matcher(profile, db_path, 400 if scores else max(30, limit * 3))
        best = max((score for _, _, score in matches), default=0.0)
        if best > 0:
            profile_scores = {soc: score / best for soc, _, score in matches}
        if not (query or request.field):
            for soc, value in profile_scores.items():
                add(soc, "profile", value)

    top_fields = sorted(survey, key=lambda name: (-survey[name], name))[:2]
    if survey and not (query or request.field or profile_scores):
        for name in top_fields:
            socs = repo.field_socs(name, 25)
            for index, soc in enumerate(socs):
                add(soc, "survey", (survey[name] / 100) * (1.0 - 0.5 * index / max(1, len(socs))))

    if not scores and not (query or request.field):
        # A profile that matched nothing and no usable survey: be honest and show the
        # general list rather than an empty page.
        cards, note = _generic(repo, request, limit)
        return DestinationsResponse(results=cards, generic=True, note=prefix + note,
                                    source=repo.source())

    facts = repo.facts(list(scores))
    _, growth = repo.all_occupations()
    present = {name for name, on in (("query", bool(query)), ("field", bool(request.field)
                                                              and not query),
                                     ("profile", bool(profile_scores)), ("survey", bool(survey)))
               if on}
    ranked: list[tuple[float, float, str, DestinationCard]] = []
    over: list[tuple[float, float, str, DestinationCard]] = []
    limit_words = LIMIT_WORDS.get(request.max_education or "", "")
    for soc, signals in scores.items():
        if soc not in facts:
            continue
        fact = facts[soc]
        allowed = _allowed(fact, request.max_education)
        # Only a job they searched for by name is kept when it is over their schooling limit.
        if not allowed and soc not in matches:
            continue
        if soc in profile_scores:
            signals["profile"] = profile_scores[soc]
        leaning = [name for name in fields_for(soc) if name in survey]
        if leaning and "survey" not in signals:
            signals["survey"] = max(survey[name] for name in leaning) / 100
        total = sum(WEIGHTS[name] for name in present) or 1.0
        score = 100 * sum(WEIGHTS[name] * min(1.0, signals.get(name, 0.0))
                          for name in present) / total

        reasons: list[str] = []
        if soc in matches:
            reasons.append(_match_reason(matches[soc], query))
        if "field" in signals and request.field:
            reasons.append(f"In {request.field}, ordered by pay and openings")
        if signals.get("profile", 0) >= 0.35:
            reasons.append("Close to the wording of your profile")
        lean = [name for name in leaning if name in top_fields and survey[name] >= SURVEY_LEAN]
        if lean:
            reasons.append(f"Your survey leans {lean[0]}")
        card = build_card(fact, request.target_salary, None, growth)
        if request.target_salary and card.salary_check:
            target = salary.money(request.target_salary)
            if card.salary_check.status == "beyond":
                score *= BEYOND_DEMOTION
                reasons.append(f"Your {target} target is beyond this job's usual pay range")
            elif card.pay and card.pay.median and card.pay.median >= request.target_salary:
                score = min(100.0, score + 5)
                reasons.append(f"Median pay meets your {target} target")
        if not allowed:
            reasons.append(f"Needs more schooling than your limit of {limit_words}: "
                           f"{card.education.label}")
        card = card.model_copy(update={
            "fit": Fit(score=round(max(0.0, min(100.0, score))), reasons=reasons),
            "over_limit": not allowed})
        (ranked if allowed else over).append((-score, -_weight(fact), fact.title, card))

    ranked.sort(key=lambda item: item[:3])
    over.sort(key=lambda item: item[:3])
    cards = [card for *_, card in ranked[:limit]]
    flagged = [card for *_, card in over[:max(0, limit - len(cards))]]
    if flagged:
        count = len(flagged)
        these = "It is" if count == 1 else "They are"
        if cards:
            note = ("Ranked from what you have told us so far. Pay and outlook are national "
                    f"figures. {count} more match{'es' if count != 1 else ''} for “{query}” "
                    f"need{'s' if count == 1 else ''} more schooling than your limit of "
                    f"{limit_words}. {these} listed last, marked.")
        else:
            note = (f"“{query}” matched {count} job{'s' if count != 1 else ''}, but "
                    f"{'it needs' if count == 1 else 'they need'} more schooling than your "
                    f"limit of {limit_words}. {these} shown anyway, marked, so you can see "
                    "what the route would take. Raise the limit to plan for "
                    f"{'it' if count == 1 else 'them'}.")
    elif cards:
        note = "Ranked from what you have told us so far. Pay and outlook are national figures."
    elif query and not title_words(query):
        note = (f"“{query}” has no letters or numbers to search for. Type a job title, for "
                "example “nurse” or “electrician”.")
    elif query:
        note = (f"No job title contains “{query}” as a whole word. Try the usual name for the "
                "job, or browse a field instead.")
    elif request.field and request.max_education:
        note = (f"Nothing in {request.field} fits within your schooling limit of "
                f"{limit_words}. Try raising it.")
    elif request.field:
        note = (f"No occupations are listed under {request.field} in the career data built "
                "here.")
    elif request.max_education:
        note = (f"Nothing we matched to you fits within your schooling limit of {limit_words}. "
                "Try raising it.")
    else:
        note = "Nothing matched what you have told us so far. Try a job title or a field."
    return DestinationsResponse(results=cards + flagged, generic=False, note=prefix + note,
                                source=repo.source())
