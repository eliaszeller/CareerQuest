"""Salary check: band boundaries, missing percentiles and BLS top-coding."""

import pytest

from app.careers.outlook import OutlookRow
from app.pathways import salary
from app.pathways.cards import pay_for
from app.repositories.careers import OccupationFacts
from app.schemas.pathways import Pay

FULL = Pay(p10=40000, p25=50000, median=60000, p75=80000, p90=100000, top_coded=False,
           source="bls", year=2024)


@pytest.mark.parametrize(("target", "status"), [
    (1, "lower"), (49999, "lower"), (50000, "lower"),
    (50001, "typical"), (60000, "typical"),
    (60001, "above_typical"), (80000, "above_typical"),
    (80001, "top_tenth"), (100000, "top_tenth"),
    (100001, "beyond"), (500000, "beyond"),
])
def test_band_boundaries(target: int, status: str) -> None:
    result = salary.check(FULL, target)
    assert result.status == status
    assert "not career stages" in result.note
    assert f"${target:,}" in result.note and "BLS 2024" in result.note


def test_notes_use_the_design_wording() -> None:
    assert "within the lower range for this job" in salary.check(FULL, 45000).note
    assert "typical" in salary.check(FULL, 55000).note
    assert "above typical" in salary.check(FULL, 70000).note
    assert "tenth" in salary.check(FULL, 90000).note
    assert "beyond the usual range" in salary.check(FULL, 150000).note


def test_no_pay_is_unknown() -> None:
    assert salary.check(None, 60000).status == "unknown"
    empty = Pay(top_coded=False, source="bls")
    assert salary.check(empty, 60000).status == "unknown"


def test_median_only_never_claims_more_than_it_knows() -> None:
    only = Pay(median=60000, top_coded=False, source="bls", year=2024)
    assert salary.check(only, 30000).status == "typical"  # no 25th percentile to compare with
    above = salary.check(only, 90000)
    assert above.status == "above_typical" and "cannot say how far" in above.note


def test_postings_pay_has_no_ninetieth_percentile() -> None:
    posted = Pay(p25=50000, median=60000, p75=80000, top_coded=False, source="postings")
    assert salary.check(posted, 70000).status == "above_typical"
    high = salary.check(posted, 200000)
    assert high.status == "above_typical" and "cannot say how rare" in high.note
    assert "posted salaries" in high.note


def test_top_coded_median_means_at_least() -> None:
    capped = Pay(p10=90000, p25=180000, median=239200, p75=239200, p90=239200, top_coded=True,
                 source="bls", year=2024)
    assert salary.check(capped, 150000).status == "lower"
    typical = salary.check(capped, 239200)
    assert typical.status == "typical" and "at least $239,200" in typical.note
    over = salary.check(capped, 300000)
    assert over.status == "unknown" and "does not publish pay above $239,200" in over.note


def test_top_coded_upper_percentiles_only() -> None:
    capped = Pay(p10=80000, p25=120000, median=180000, p75=220000, p90=239200, top_coded=True,
                 source="bls", year=2024)
    assert salary.check(capped, 200000).status == "above_typical"
    top = salary.check(capped, 230000)
    assert top.status == "top_tenth" and "at least $239,200" in top.note
    assert salary.check(capped, 239201).status == "unknown"  # never "beyond" a cap


def test_pay_prefers_bls_then_postings_then_nothing() -> None:
    row = OutlookRow(soc6="29-1249", title="Surgeons", median=239200, p25=180000, p75=239200,
                     p90=239200, top_coded=True, wage_year=2024)
    facts = OccupationFacts(soc="29-1249.00", title="Surgeons", description="Operate.",
                            outlook=row, postings_pay=(1.0, 2.0, 3.0))
    pay = pay_for(facts)
    assert pay.source == "bls" and pay.top_coded and pay.median == 239200 and pay.year == 2024
    posted = pay_for(OccupationFacts(soc="x", title="x", description="x",
                                     postings_pay=(50000.4, 60000.0, 70000.6)))
    assert (posted.source, posted.p25, posted.median, posted.p75, posted.p10) == (
        "postings", 50000, 60000, 70001, None)
    no_median = OutlookRow(soc6="27-2011", title="Actors")
    assert pay_for(OccupationFacts(soc="x", title="x", description="x",
                                   outlook=no_median)) is None
