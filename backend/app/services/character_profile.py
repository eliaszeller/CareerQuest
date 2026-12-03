"""Conservative, deterministic extraction. No model calls or inferred proficiency."""

from __future__ import annotations

import re

from app.schemas.character import CharacterEntry, CharacterProfile
from app.services.resume_profile import _certifications, _heading_for, _lines, _name, _skills

EXTRA_HEADINGS = {
    "interests": "interests",
    "personal interests": "interests",
    "hobbies": "hobbies",
    "hobbies and interests": "hobbies",
    "coursework": "classes",
    "relevant coursework": "classes",
    "courses": "classes",
    "classes": "classes",
    "activities": "experience",
    "extracurricular activities": "experience",
    "volunteering": "experience",
    "volunteer work": "experience",
    "leadership experience": "experience",
    "project experience": "projects",
    "personal projects": "projects",
    "relevant projects": "projects",
}
CATEGORIES = (
    "education",
    "experience",
    "skills",
    "interests",
    "classes",
    "hobbies",
    "projects",
    "certifications",
)


_MONTH = (
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?"
)
# A year, or "Present"/"Current", marks the line that opens a job or project.
_DATE = re.compile(
    rf"\b(?:19|20)\d{{2}}\b|\b(?:present|current|now)\b|\b{_MONTH}\s*(?:19|20)\d{{2}}"
    r"|\b\d{1,2}/(?:19|20)?\d{2}\b",
    re.I,
)
# A date glued to the end of a heading by PDF extraction, e.g. "BusinessMay 2027".
_GLUED_DATE = re.compile(
    rf"(?<=[a-z])(?=(?:{_MONTH}|summer|spring|fall|winter)\s*(?:19|20)\d{{2}})", re.I
)


# Description lines usually open with a past-tense verb; job headers do not.
_ACTION_WORDS = {"built", "led", "ran", "wrote", "made", "taught", "won", "grew", "cut", "drove"}


def _dated_header(line: str) -> bool:
    """A short, non-bullet line carrying a date, such as an employer and its dates."""
    first_word = (line.split() or [""])[0].casefold().strip(",:")
    return (
        not line.startswith("• ")
        and not (first_word.endswith("ed") or first_word in _ACTION_WORDS)
        and len(line) <= 140
        and not line.rstrip().endswith(".")
        and bool(_DATE.search(line))
    )


def _title_line(line: str) -> bool:
    """A short role or employer line that can sit just above its dated line."""
    return (
        not line.startswith("• ")
        and len(line) <= 70
        and not line.rstrip().endswith((".", ","))
        and not _DATE.search(line)
        and line[:1].isupper()
    )


def _structured_blocks(category: str, values: list[str]) -> list[str]:
    """Split long resume sections into reviewable jobs, schools, and projects."""
    blocks: list[list[str]] = []
    current: list[str] = []
    has_bullet = False
    has_date = False
    for line in values:
        is_bullet = line.startswith("• ")
        school_start = category == "education" and bool(
            re.search(r"\b(?:university|college|school|institute|academy)\b", line, re.I)
        )
        job_section = category in ("experience", "projects")
        after_bullets = job_section and has_bullet and not is_bullet and bool(
            re.search(r"\s{3,}", line)
        )
        # A second dated line (after the first job's details) opens the next job.
        # "Role" on its own line just above "Employer | dates" moves with it.
        new_dated_job = (
            job_section and has_date and (has_bullet or len(current) > 1) and _dated_header(line)
        )
        if current and (school_start or after_bullets or new_dated_job):
            carried: list[str] = []
            if (
                new_dated_job
                and len(current) > 2
                and _title_line(current[-1])
                and not any(_dated_header(item) for item in current[-1:])
            ):
                carried = [current.pop()]
            blocks.append(current)
            current = carried
            has_bullet = False
            has_date = False
        current.append(line)
        has_bullet = has_bullet or is_bullet
        has_date = has_date or (job_section and _dated_header(line))
    if current:
        blocks.append(current)
    return ["\n".join(block) for block in blocks]


def build_character_draft(text: str) -> tuple[CharacterProfile, list[str]]:
    sections: dict[str, list[str]] = {key: [] for key in CATEGORIES}
    active = None
    unclassified = False
    # "- " bullets count as bullets here, so one job's details stay with that job.
    lines = _lines(re.sub(r"(?m)^[ \t]*[-–][ \t]+", "• ", text))
    for line in lines:
        if re.search(r"[\w.+-]+@[\w.-]+\.[A-Za-z]+|https?://|www\.", line):
            unclassified = True
            continue
        if re.fullmatch(r"[+()\d\s.-]{7,}", line) and len(re.sub(r"\D", "", line)) >= 10:
            unclassified = True
            continue
        prefix, separator, remainder = line.partition(":")
        inline_heading = EXTRA_HEADINGS.get(prefix.casefold()) or _heading_for(prefix)
        if separator and remainder.strip() and inline_heading in sections:
            sections[inline_heading].append(remainder.strip())
            continue
        normalized = line.rstrip(":").casefold().replace("&", "and")
        heading = EXTRA_HEADINGS.get(normalized) or _heading_for(line.rstrip(":"))
        if heading:
            active = heading if heading in sections else None
            continue
        # Inline coursework is common inside education sections.
        inline = re.match(r"^(?:relevant )?(?:coursework|courses|classes):\s*(.+)", line, re.I)
        if inline:
            sections["classes"].append(inline.group(1))
        elif active:
            sections[active].append(line)
        else:
            unclassified = True

    entries: list[CharacterEntry] = []
    for category, values in sections.items():
        if category == "skills":
            # Keep every explicit skill, not a degree-biased top-ten shortlist.
            values = _skills("", values)
        elif category == "certifications":
            # Name the familiar credentials, and keep every other line as written
            # so a credential missing from the known list is never dropped.
            values = _certifications("\n".join(values)) + [
                item
                for line in values
                if not _certifications(line)
                for item in (line.strip(" •*-"),)
                if item
            ]
        elif category in ("interests", "classes", "hobbies"):
            values = [
                item.strip(" •*-")
                for line in values
                for item in re.split(r"[;|]|,(?![^()]*\))", line)
            ]
        else:
            # Preserve order and context instead of guessing employer/role relationships.
            # Bound each editable block without silently dropping long sections.
            source_blocks = _structured_blocks(category, values)
            values = [
                source[offset : offset + 1900]
                for source in source_blocks
                for offset in range(0, len(source), 1900)
            ]
        seen: set[str] = set()
        for value in (
            part
            for original in values
            for part in [original[i : i + 1900] for i in range(0, len(original), 1900)]
        ):
            value = value.strip()
            if not value or (
                category not in ("education", "experience", "projects") and value.casefold() in seen
            ):
                continue
            seen.add(value.casefold())
            first, _, rest = value.partition("\n")
            first_parts = re.split(r"\s{3,}|\t+", _GLUED_DATE.sub("   ", first.strip(), count=1))
            title = re.sub(r"^[•*]\s*", "", first_parts[0])[:160]
            first_metadata = " | ".join(part.strip() for part in first_parts[1:] if part.strip())
            details = (
                "\n".join(part for part in (first_metadata, rest) if part)
                if len(first) <= 160
                else value
            )
            entries.append(
                CharacterEntry(
                    category=category,
                    title=title,
                    details=details,
                    source="resume",
                    status="suggested",
                    evidence=value[:500],
                )
            )
    warnings = [
        "Suggestions are extracted text, not verified skills or qualifications. "
        "Check grouped sections and edit, confirm, or remove each item."
    ]
    if unclassified:
        warnings.append(
            "Contact details and unrecognized sections are not imported. "
            "Compare with your document and add anything missing."
        )
    if len(entries) > 200:
        warnings.append("Only the first 200 items were imported. Add any missing details manually.")
    if not entries:
        warnings.append(
            "No recognized sections were found. You can still build your character manually."
        )
    name = _name(lines)
    if name and name.casefold() in EXTRA_HEADINGS:
        name = None
    return CharacterProfile(name=(name or "")[:80], entries=entries[:200]), warnings
