"""Checks shared by the model features: are the numbers in a sentence backed by its sources?"""

from __future__ import annotations

import re

# "three years", "two more semesters": a number written as a word is still a number.
WORD_NUMBERS = {
    "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7",
    "eight": "8", "nine": "9", "ten": "10", "eleven": "11", "twelve": "12", "fifteen": "15",
    "eighteen": "18", "twenty": "20",
}
_WORD_NUMBER = re.compile(
    r"\b(" + "|".join(WORD_NUMBERS) + r")\b(?=[\s-]+(?:more\s+|extra\s+|additional\s+|full\s+)?"
    r"(?:and\s+a\s+half\s+)?(?:years?|months?|weeks?|semesters?|terms?|credits?|hours?|"
    r"percent|thousand|million|dollars?))", re.IGNORECASE)
_REFERENCE = re.compile(r"\b[FC]\d+\b")  # fact ids (F3) and course ids (C12) are not numbers
_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")


def numbers(text: str) -> set[str]:
    """Every number in ``text`` in a comparable form ("$11,950" and "11950" are the same)."""
    cleaned = _REFERENCE.sub(" ", text)
    found = {match.replace(",", "") for match in _NUMBER.findall(cleaned)}
    found |= {WORD_NUMBERS[word.casefold()] for word in _WORD_NUMBER.findall(cleaned)}
    # "4.0" and "4" are the same figure.
    return {value[:-2] if value.endswith(".0") else value for value in found}


def grounded(text: str, sources: str) -> bool:
    """True when every number in ``text`` also appears in ``sources``."""
    return numbers(text) <= numbers(sources)


def clean_line(value: object, limit: int) -> str | None:
    """One trimmed line of model text, or None when it is not a usable string."""
    if not isinstance(value, str):
        return None
    text = " ".join(value.split())
    return text if 0 < len(text) <= limit else None
