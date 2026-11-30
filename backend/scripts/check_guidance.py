"""Keep the hand-written guidance honest. Run with --check in CI.

backend/app/data/majors.v1.json, milestones.v1.json and referrals.v1.json are written by the
CareerQuest team, not taken from an official source. They may only say what is widely true,
so this script fails when any sentence in them contains:

- a currency sign (a fee or a price);
- a digit (a score, a fee, a date, a deadline, a statistic: if a number is general enough
  to be true everywhere it can be written as a word, and the rest do not belong here);
- a month name (a calendar date);
- a name that looks like a school or an employer: "... University", "College of ...", or
  any capitalised word in the middle of a sentence that is not on the short allowlist below.

It also checks that each file carries ``reviewed_by`` and ``reviewed_on`` (null until a
counsellor signs the file off) and the standard ``note`` the app shows beside the guidance.

    python scripts/check_guidance.py           # report
    python scripts/check_guidance.py --check   # report, and exit 1 on any problem
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "app" / "data"
FILES = ("majors.v1.json", "milestones.v1.json", "referrals.v1.json")
NOTE = "General guidance written by the CareerQuest team, not an official source."
# Keys whose values are codes or names of occupations, not guidance sentences.
SKIPPED_KEYS = {"socs", "title", "version", "order", "reviewed_by", "reviewed_on"}
# Capitalised words allowed in the middle of a sentence: the language, product and data
# names, and words that are part of a degree or licence title. Acronyms (FAFSA, CNA, LSAT)
# are always allowed. Add to this list only for words that are not a school or an employer.
ALLOWED_WORDS = {"English", "CareerQuest", "Professional", "Engineer", "I"}
ALLOWED_TOKENS = {"O*NET"}

CURRENCY = re.compile(r"[$€£¥]|\b(?:USD|dollars?)\b", re.IGNORECASE)
DIGIT = re.compile(r"\d[\d,./:-]*\d|\d")
MONTH = re.compile(
    r"\b(?:January|February|March|April|June|July|August|September|October|November|December"
    r"|Jan|Feb|Aug|Sept|Oct|Nov|Dec)\b\.?")
# "May" is also an ordinary word: only "May 1"-style dates would matter, and digits fail anyway.
SCHOOL = re.compile(
    r"\b(?:[A-Z][\w'.-]*\s+)+(?:University|College|Institute|Academy|Polytechnic|School)\b"
    r"|\b(?:University|College|Institute|Academy|School)\s+(?:of|at|for)\s+[A-Z]")
WORD = re.compile(r"[A-Za-z][\w'*-]*")
# Where a sentence starts: the first word after one of these may be capitalised.
SENTENCE_START = re.compile(r"(?:^|[.!?:”]\s+|\n\s*|[“\"(]\s*)$")


def strings(value: object, path: str = "") -> list[tuple[str, str]]:
    """Every sentence in a guidance file as (where it is, text)."""
    if isinstance(value, str):
        return [(path, value)]
    if isinstance(value, list):
        return [found for index, item in enumerate(value)
                for found in strings(item, f"{path}[{index}]")]
    if isinstance(value, dict):
        return [found for key, item in value.items() if key not in SKIPPED_KEYS
                for found in strings(item, f"{path}.{key}" if path else key)]
    return []


def capitalised_names(text: str) -> list[str]:
    """Capitalised words in the middle of a sentence that are not acronyms or allowed."""
    found = []
    for match in WORD.finditer(text):
        word = match.group()
        if not word[0].isupper() or word in ALLOWED_WORDS or word in ALLOWED_TOKENS:
            continue
        if word.isupper() and len(word) > 1:
            continue  # an acronym: FAFSA, CNA, LSAT, CPA
        if SENTENCE_START.search(text[:match.start()]):
            continue
        found.append(word)
    return found


def problems_in(text: str) -> list[str]:
    """What is wrong with one sentence of guidance. Empty when it is fine."""
    found = []
    if CURRENCY.search(text):
        found.append("names money (a currency sign or the word dollars)")
    digits = DIGIT.findall(text)
    if digits:
        found.append(f"has digits ({', '.join(digits[:3])}): scores, fees, dates and "
                     "statistics do not belong in general guidance")
    months = MONTH.findall(text)
    if months:
        found.append(f"names a month ({', '.join(months[:3])}): use relative timing")
    school = SCHOOL.search(text)
    if school:
        found.append(f"looks like a school name (“{school.group().strip()}”)")
    names = [name for name in capitalised_names(text)
             if not (school and name in school.group())]
    if names:
        found.append(f"has a capitalised name ({', '.join(dict.fromkeys(names))}): no schools "
                     "or employers; if it is neither, add it to ALLOWED_WORDS in "
                     "scripts/check_guidance.py")
    return found


def find_problems(data: dict, name: str) -> list[str]:
    """Every problem in one guidance file, as printable lines."""
    lines = []
    for key in ("reviewed_by", "reviewed_on"):
        if key not in data:
            lines.append(f"{name}: is missing \"{key}\" (use null until a counsellor has "
                         "reviewed the file)")
    if data.get("note") != NOTE:
        lines.append(f"{name}: \"note\" must be exactly: {NOTE}")
    for where, text in strings(data):
        for problem in problems_in(text):
            lines.append(f"{name}: {where}: {problem}\n    {text[:160]}")
    return lines


def review_status(data: dict, name: str) -> str:
    if data.get("reviewed_by") and data.get("reviewed_on"):
        return f"{name}: reviewed by {data['reviewed_by']} on {data['reviewed_on']}"
    return f"{name}: not yet reviewed by a counsellor (reviewed_by and reviewed_on are empty)"


def main(argv: list[str] | None = None, folder: Path = DATA) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="exit 1 when a problem is found")
    args = parser.parse_args(argv)
    found: list[str] = []
    for name in FILES:
        path = folder / name
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            found.append(f"{name}: could not be read ({type(exc).__name__})")
            continue
        print(review_status(data, name))
        found.extend(find_problems(data, name))
    if found:
        print(f"\n{len(found)} problem{'s' if len(found) != 1 else ''} in the guidance files:")
        for line in found:
            print(f"- {line}")
        return 1 if args.check else 0
    print("Guidance files hold no money, digits, dates or school names.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
