"""Hand-written guidance: majors, milestone wording and who to ask.

Three data files hold everything a student reads here that does not come from O*NET, BLS or
the College Board:

- ``majors.v1.json``: majors that commonly lead to a job, by SOC major group with entries
  for specific occupations;
- ``milestones.v1.json``: the fixed wording of every milestone (read by ``milestones.py``);
- ``referrals.v1.json``: which office answers which kind of question.

They are written by the CareerQuest team, not taken from an official source, and the app
says so wherever they are shown: ``guidance_note()`` is that sentence. Each file records
``reviewed_by`` and ``reviewed_on``, empty until a counsellor has signed it off, and
``scripts/check_guidance.py --check`` keeps scores, fees, dates and school names out of them.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

from app.schemas.pathways import Ask, Major

DATA = Path(__file__).resolve().parents[1] / "data"
GUIDANCE_FILES = ("majors.v1.json", "milestones.v1.json", "referrals.v1.json")
# Entry education below an associate degree: a college major is not how people get in.
NO_DEGREE_LEVELS = ("none", "high_school", "certificate", "some_college")


@cache
def load(name: str) -> dict:
    """One of the guidance files, by its short name ("majors", "milestones", "referrals")."""
    return json.loads((DATA / f"{name}.v1.json").read_text(encoding="utf-8"))


def guidance_note() -> str:
    """The sentence shown beside hand-written guidance."""
    return load("referrals")["note"]


def reviewed(name: str) -> bool:
    """True once a human has signed the file off (both review fields filled in)."""
    data = load(name)
    return bool(data.get("reviewed_by")) and bool(data.get("reviewed_on"))


def occupation_entry(name: str, soc: str | None) -> dict | None:
    """The file's entry for one occupation (matched on the six-digit code), if it has one."""
    if not soc:
        return None
    return next((entry for entry in load(name)["occupations"] if soc[:7] in entry["socs"]),
                None)


def majors_for(soc: str, level: str) -> list[Major]:
    """Majors that commonly lead to ``soc``: its own entry, else by entry education and group."""
    data = load("majors")
    entry = occupation_entry("majors", soc)
    if entry is not None:
        rows = entry["majors"]
    elif level in NO_DEGREE_LEVELS:
        rows = data["no_degree"]
    elif level == "associate":
        rows = data["associate"]
    else:
        rows = data["groups"].get(soc[:2], [])
    return [Major(name=row["name"], note=row.get("note")) for row in rows]


def office(name: str, life_stage: str) -> str:
    """How to name an office to a student at this life stage ("Your school counsellor")."""
    who = load("referrals")["offices"][name]["who"]
    return who.get(life_stage) or who["default"]


def referral(topic: str, life_stage: str, title: str = "", load_text: str = "") -> Ask:
    """Who to ask about ``topic``, and the question to take to them."""
    entry = load("referrals")["topics"][topic]
    question = entry["question"].replace("{title}", title).replace("{load}", load_text)
    return Ask(who=office(entry["office"], life_stage), question=question)


def offices(life_stage: str) -> dict[str, str]:
    """Every office's name at this life stage, keyed by its short name."""
    return {name: office(name, life_stage) for name in load("referrals")["offices"]}
