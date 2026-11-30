"""Destination ranking: signals, reasons in words, filters and the no-signal list."""

from pathlib import Path

from app.pathways.destinations import GENERIC_NOTE, rank_destinations
from app.repositories.careers import CareerRepository
from app.schemas.pathways import DestinationsRequest

DS, RN, EL = "15-2051.00", "29-1141.00", "47-2111.00"


def no_match(text, db_path, top):
    return []


def rank(db: Path, matcher=no_match, **fields):
    return rank_destinations(CareerRepository(db), DestinationsRequest(**fields), db, matcher)


def socs(response) -> list[str]:
    return [card.soc for card in response.results]


def test_no_signal_gives_a_labelled_general_list(pathways_db: Path) -> None:
    response = rank(pathways_db)
    assert response.generic is True and response.note == GENERIC_NOTE
    # Above the all-occupation median (50,000), most openings first. All three qualify:
    # nurses 190,000 openings, electricians 80,000, data scientists 20,000.
    assert socs(response) == [RN, EL, DS]
    assert all(card.fit.score == 0 for card in response.results)
    assert response.source.name.startswith("O*NET")
    card = response.results[0]
    assert card.pay.median == 90000 and card.outlook.growth_pct == 6.0
    assert "190,000 openings" in card.outlook.label
    assert card.summary.startswith("Assess patient health problems")
    assert card.salary_check is None

    capped = rank(pathways_db, max_education="high_school", limit=5)
    assert socs(capped) == [EL] and capped.generic


def test_general_list_without_bls_says_pay_is_not_built(career_db: Path) -> None:
    response = rank(career_db)
    assert response.generic and "not built" in response.note
    assert set(socs(response)) == {DS, RN, EL}
    assert all(card.pay is None and card.outlook is None for card in response.results)
    assert {card.education.source for card in response.results} == {"job_zone", "override"}


def test_query_search_ranks_exact_title_first(pathways_db: Path) -> None:
    response = rank(pathways_db, query="data")
    assert response.generic is False
    assert socs(response) == [DS, EL]  # "Data Scientists", then "Data Center Electrician"
    assert response.results[0].fit.reasons[0] == "Matches your search for “data”"
    assert response.results[0].fit.score > response.results[1].fit.score

    exact = rank(pathways_db, query="registered nurses").results[0]
    assert exact.soc == RN and exact.fit.score == 100
    nothing = rank(pathways_db, query="astronaut")
    assert nothing.results == [] and "astronaut" in nothing.note and not nothing.generic


def test_field_browse_covers_new_fields_and_orders_by_pay_times_openings(pathways_db) -> None:
    technology = rank(pathways_db, field="Technology")
    assert socs(technology) == [DS]
    assert "In Technology" in technology.results[0].fit.reasons[0]
    assert socs(rank(pathways_db, field="Healthcare")) == [RN]
    assert socs(rank(pathways_db, field="Trades")) == [EL]
    assert rank(pathways_db, field="Arts").results == []

    repo = CareerRepository(pathways_db)
    assert repo.field_socs("Technology") == [DS]
    # Across fields the repository order is pay x openings, not the alphabet.
    assert repo.general_socs() == [RN, EL, DS]


def test_profile_text_drives_ranking_and_reason(pathways_db: Path) -> None:
    def matcher(text, db_path, top):
        assert "python" in text.casefold() and "statistics" in text.casefold()
        return [(DS, "Data Scientists", 0.5), (RN, "Registered Nurses", 0.1)]

    response = rank(pathways_db, matcher, profile_text="Built Python dashboards",
                    skills=["Statistics"])
    assert socs(response) == [DS, RN]
    assert response.results[0].fit.score == 100
    assert "Close to the wording of your profile" in response.results[0].fit.reasons
    assert response.results[1].fit.reasons == []  # a weak match earns no claim


def test_survey_scores_pick_top_fields(pathways_db: Path) -> None:
    response = rank(pathways_db, survey_scores={"Healthcare": 82.0, "Trades": 61.0,
                                                "Business": 40.0, "Law": 10.0})
    assert socs(response) == [RN, EL]
    assert response.results[0].fit.reasons == ["Your survey leans Healthcare"]
    assert response.results[0].fit.score == 82
    assert response.results[1].fit.reasons == ["Your survey leans Trades"]
    # Unknown categories and zero scores are ignored rather than trusted.
    assert rank(pathways_db, survey_scores={"Astronaut": 99.0, "Law": 0.0}).generic


def test_profile_that_matches_nothing_falls_back_to_the_general_list(pathways_db) -> None:
    response = rank(pathways_db, profile_text="zzzz")
    assert response.generic and socs(response) == [RN, EL, DS]


def test_target_salary_adds_reasons_and_demotes_beyond(pathways_db: Path) -> None:
    def matcher(text, db_path, top):
        return [(EL, "Electricians", 0.5), (DS, "Data Scientists", 0.45)]

    plain = rank(pathways_db, matcher, profile_text="wiring")
    assert socs(plain) == [EL, DS]
    # Electricians' 90th percentile is 105,000, so 150,000 is beyond; it drops but stays.
    response = rank(pathways_db, matcher, profile_text="wiring", target_salary=150000)
    assert socs(response) == [DS, EL]
    electrician = response.results[1]
    assert electrician.salary_check.status == "beyond"
    assert "Your $150,000 target is beyond this job's usual pay range" in electrician.fit.reasons
    met = rank(pathways_db, matcher, profile_text="wiring", target_salary=60000)
    assert all("Median pay meets your $60,000 target" in card.fit.reasons
               for card in met.results)
    assert met.results[0].salary_check.status == "typical"  # 60,000 against a 62,000 median


def test_max_education_drops_higher_entry_jobs(pathways_db: Path) -> None:
    def matcher(text, db_path, top):
        return [(DS, "Data Scientists", 0.5), (RN, "Registered Nurses", 0.4),
                (EL, "Electricians", 0.3)]

    assert socs(rank(pathways_db, matcher, profile_text="x y z")) == [DS, RN, EL]
    # Nurses stay at "associate" because the override records the associate-degree route.
    assert socs(rank(pathways_db, matcher, profile_text="x y z", max_education="associate")) == [
        RN, EL]
    assert socs(rank(pathways_db, matcher, profile_text="x y z",
                     max_education="high_school")) == [EL]
    filtered = rank(pathways_db, query="data scientists", max_education="high_school")
    assert filtered.results == [] and not filtered.generic


def test_default_matcher_uses_occupation_wording(pathways_db: Path) -> None:
    import pytest
    pytest.importorskip("sklearn")
    response = rank_destinations(
        CareerRepository(pathways_db),
        DestinationsRequest(profile_text="registered nurse patient care nursing"), pathways_db)
    assert socs(response)[0] == RN and not response.generic
