"""The hand-written guidance files (majors, milestones, referrals) and the script that keeps
scores, fees, dates and school names out of them. No FastAPI here."""

from __future__ import annotations

import copy
import importlib.util
import json
import sys
from pathlib import Path

import pytest

from app.pathways.guidance import (
    GUIDANCE_FILES,
    guidance_note,
    load,
    majors_for,
    office,
    offices,
    referral,
    reviewed,
)
from app.pathways.trails import load_overrides

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
DATA = Path(__file__).resolve().parents[1] / "app" / "data"
LIFE_STAGES = ("high_school", "college", "graduate_or_professional", "workforce")
NOTE = "General guidance written by the CareerQuest team, not an official source."


@pytest.fixture(scope="module")
def check_guidance():
    spec = importlib.util.spec_from_file_location("cq_check_guidance",
                                                  SCRIPTS / "check_guidance.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_each_file_says_what_it_is_and_who_reviewed_it() -> None:
    assert GUIDANCE_FILES == ("majors.v1.json", "milestones.v1.json", "referrals.v1.json")
    for name in ("majors", "milestones", "referrals"):
        data = load(name)
        assert data["note"] == NOTE == guidance_note()
        # Nobody has signed these off yet, and the files say so.
        assert data["reviewed_by"] is None and data["reviewed_on"] is None
        assert reviewed(name) is False


def test_majors_by_occupation_group_and_entry_level() -> None:
    analyst = majors_for("13-1111.00", "bachelors")
    assert [major.name for major in analyst] == [
        "Any major", "Business, economics or finance",
        "Engineering, statistics or another quantitative major"]
    assert analyst[0].note == ("Consulting firms hire from many majors and screen on grades, so "
                               "choose a subject you can do well in.")
    # A detailed O*NET code uses its six-digit entry; a physician specialty shares one.
    assert majors_for("29-1229.04", "doctoral_professional") == majors_for(
        "29-1216.00", "doctoral_professional")
    assert majors_for("29-1216.00", "doctoral_professional")[0].name.startswith("Any major")
    # No entry of its own: the SOC major group.
    assert majors_for("15-1211.00", "bachelors")[0].name == (
        "Computer science or software engineering")
    assert majors_for("19-2031.00", "bachelors")[0].name == "The science closest to the job"
    # Below an associate degree a major is not how people get in, whatever the group.
    assert majors_for("43-4051.00", "high_school")[0].name == "No college major is needed"
    assert majors_for("15-1232.00", "some_college")[0].name == "No college major is needed"
    assert majors_for("29-2034.00", "associate")[0].name.startswith("The associate degree")
    # An occupation's own entry wins over the entry-level rule (electricians).
    assert majors_for("47-2111.00", "high_school")[1].name.startswith("An electrical program")
    assert majors_for("99-9999.00", "bachelors") == []


def test_majors_cover_every_group_and_every_hand_written_route() -> None:
    data = load("majors")
    groups = {"11", "13", "15", "17", "19", "21", "23", "25", "27", "29", "31", "33", "35", "37",
              "39", "41", "43", "45", "47", "49", "51", "53", "55"}
    assert set(data["groups"]) == groups
    listed = {soc for entry in data["occupations"] for soc in entry["socs"]}
    assert set(load_overrides()) <= listed
    # The common careers the plan names, beyond the routes file.
    for soc in ("13-1111", "13-2051", "13-1161", "11-2021", "13-1071", "15-1252", "15-2051",
                "17-2051", "17-2141", "17-2071", "25-2021", "25-2031", "21-1021", "21-1023",
                "19-3033", "19-3034", "27-1024", "27-3023"):
        assert soc in listed, soc
    every = [*data["no_degree"], *data["associate"],
             *[major for rows in data["groups"].values() for major in rows],
             *[major for entry in data["occupations"] for major in entry["majors"]]]
    for major in every:
        assert set(major) == {"name", "note"} and major["name"].strip()
        assert major["note"] is None or major["note"].strip()
    assert all(len(entry["majors"]) >= 1 for entry in data["occupations"])
    seen: list[str] = [soc for entry in data["occupations"] for soc in entry["socs"]]
    assert len(seen) == len(set(seen))  # one entry per occupation


def test_referrals_name_the_right_office_for_each_life_stage() -> None:
    assert office("advisor", "high_school") == "Your school counsellor"
    assert office("advisor", "college") == "Your academic advisor"
    assert office("financial_aid", "college") == "The financial aid office"
    assert office("financial_aid", "high_school").startswith("The financial aid office at each")
    assert office("career_centre", "high_school") == "Your school counsellor"
    assert office("licensing_board", "workforce") == "Your state licensing board"
    assert set(offices("college")) == {"advisor", "financial_aid", "career_centre", "transfer",
                                       "licensing_board", "admissions", "international"}
    ask = referral("net_price", "college")
    assert ask.who == "The financial aid office" and "grants and scholarships" in ask.question
    assert referral("what_next", "college", "Registered Nurses").question.endswith(
        "career as: Registered Nurses?")
    assert referral("course_load", "high_school", "", "6 classes").question.startswith(
        "Is 6 classes a sensible load")
    data = load("referrals")
    for topic, entry in data["topics"].items():
        assert entry["office"] in data["offices"], topic
        for stage in LIFE_STAGES:
            ask = referral(topic, stage, "Nurses", "15 credits")
            assert ask.who.strip() and ask.question.endswith("?"), (topic, stage)
            assert "{" not in ask.question, (topic, stage)


def test_milestone_wording_file_is_complete() -> None:
    data = load("milestones")
    for name, template in data["templates"].items():
        assert template["label"].strip() and template.get("detail"), name
        kind = name.split(":")[0]
        assert kind in ("class", "exam", "application", "licence", "experience", "money",
                        "backup", "stage"), name
        if kind != "stage":
            assert "order" in template and template.get("timing"), name
    assert set(data["groups"]) >= {"default", "11", "29", "47", "55"}
    for group in data["groups"].values():
        assert set(group) == {"subjects", "try_it"}
    for entry in data["occupations"]:
        for extra in entry["milestones"]:
            assert extra["id"].split(":")[0] in ("class", "exam", "application", "licence",
                                                 "experience", "money", "backup")


# --- scripts/check_guidance.py ---------------------------------------------------------


def test_the_real_guidance_files_pass(check_guidance, capsys) -> None:
    assert check_guidance.main(["--check"]) == 0
    out = capsys.readouterr().out
    assert out.count("not yet reviewed by a counsellor") == 3
    assert "no money, digits, dates or school names" in out


@pytest.mark.parametrize("sentence, reason", [
    ("Expect to pay about $40 for the test.", "money"),
    ("The application costs fifty dollars.", "money"),
    ("Aim for a 3.5 GPA.", "digits"),
    ("Most admitted students score 510 or more.", "digits"),
    ("Apply by 1 December.", "digits"),
    ("The form opens on October first.", "month"),
    ("Take the test in 2027.", "digits"),
    ("About 80% of applicants get in.", "digits"),
    ("Apply to Arizona State University first.", "school"),
    ("The University of Colorado has a good program.", "school"),
    ("Ask whether Harvard counts the credit.", "capitalised"),
    ("Firms such as Deloitte recruit early.", "capitalised"),
    ("Enrol at Front Range Community College.", "school"),
])
def test_bad_guidance_is_caught(check_guidance, sentence, reason) -> None:
    found = " ".join(check_guidance.problems_in(sentence))
    assert reason in found, (sentence, found)


@pytest.mark.parametrize("sentence", [
    "File the FAFSA and run each school's net price calculator.",
    "Ask about dual-credit classes and a nursing assistant (CNA) course.",
    "Open an LSAC account before you register for the LSAT.",
    "O*NET lists this as part of the job: “{task}” How much of your week is that?",
    "From an accredited engineering program if you want the Professional Engineer licence.",
    "English, history, government and any debate or speech class",
    "Three questions to ask:\nWhat does a typical week really look like?",
    "the fall of your senior year",
    "You may apply in the spring. Ask the program.",
    "General guidance written by the CareerQuest team, not an official source.",
])
def test_good_guidance_passes(check_guidance, sentence) -> None:
    assert check_guidance.problems_in(sentence) == [], sentence


def test_check_fails_on_a_doctored_copy(check_guidance, tmp_path, capsys) -> None:
    for name in check_guidance.FILES:
        (tmp_path / name).write_text((DATA / name).read_text(encoding="utf-8"), encoding="utf-8")
    assert check_guidance.main(["--check"], folder=tmp_path) == 0
    majors = json.loads((tmp_path / "majors.v1.json").read_text(encoding="utf-8"))
    doctored = copy.deepcopy(majors)
    doctored["groups"]["13"][0]["note"] = "Stanford graduates start on $90,000."
    del doctored["reviewed_on"]
    doctored["note"] = "Official guidance."
    (tmp_path / "majors.v1.json").write_text(json.dumps(doctored), encoding="utf-8")
    capsys.readouterr()
    assert check_guidance.main(["--check"], folder=tmp_path) == 1
    out = capsys.readouterr().out
    assert "groups.13[0].note" in out and "names money" in out and "has digits" in out
    assert "Stanford" in out and 'is missing "reviewed_on"' in out and '"note" must be' in out
    # Without --check it reports and exits 0; a missing file is a problem, not a crash.
    assert check_guidance.main([], folder=tmp_path) == 0
    (tmp_path / "referrals.v1.json").unlink()
    assert check_guidance.main(["--check"], folder=tmp_path) == 1
    # Codes and titles are not sentences: a six-digit SOC code is not "digits".
    assert check_guidance.find_problems(majors, "majors.v1.json") == []
    signed = dict(majors, reviewed_by="A. Counsellor", reviewed_on="spring term")
    assert "reviewed by A. Counsellor" in check_guidance.review_status(signed, "majors.v1.json")
