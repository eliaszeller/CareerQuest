from __future__ import annotations

import re
import tempfile
import zipfile
from pathlib import Path

import fitz
from docx import Document
from fastapi import UploadFile
from pypdf import PdfReader
from starlette.concurrency import run_in_threadpool

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt"}
MAX_TEXT_CHARACTERS = 100_000
MAX_DOCX_ENTRIES = 500
MAX_DOCX_EXPANDED_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 40


class ResumeError(ValueError):
    """A safe, user-displayable resume processing error."""


def _detect_type(data: bytes, extension: str) -> str:
    if data.startswith(b"%PDF-"):
        detected = ".pdf"
    elif data.startswith(b"PK\x03\x04"):
        detected = ".docx"
    else:
        try:
            data.decode("utf-8")
            detected = ".txt"
        except UnicodeDecodeError as exc:
            raise ResumeError(
                "The file content is not a supported PDF, DOCX, or UTF-8 text file."
            ) from exc
    if detected != extension:
        raise ResumeError("The file content does not match its filename extension.")
    return detected


def _extract_pdf(path: Path) -> str:
    try:
        reader = PdfReader(path)
        if reader.is_encrypted:
            raise ResumeError(
                "Encrypted PDFs are not supported. Save an unencrypted copy "
                "or enter details manually."
            )
        with fitz.open(path) as document:
            if document.needs_pass:
                raise ResumeError("Save an unencrypted PDF or enter details manually.")
            if len(document) > MAX_PDF_PAGES:
                raise ResumeError("Use a resume with 40 pages or fewer.")
            pages = []
            length = 0
            for page in document:
                text = _pdf_page_text(page)
                length += len(text)
                if length > MAX_TEXT_CHARACTERS:
                    raise ResumeError("This document contains too much text. Use a shorter resume.")
                pages.append(text)
            return "\n".join(pages)
    except ResumeError:
        raise
    except Exception as exc:
        raise ResumeError(
            "This PDF could not be read. Try exporting it again or enter details manually."
        ) from exc


def _color_luminance(color: int) -> float:
    """Approximate perceived brightness for a PyMuPDF 0xRRGGBB color."""
    red, green, blue = (color >> 16) & 255, (color >> 8) & 255, color & 255
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def _overlapping_alternative(first: dict, second: dict) -> bool:
    """True when two PDF lines occupy the same visual slot, not separate columns."""
    ax0, ay0, ax1, ay1 = first["bbox"]
    bx0, by0, bx1, by1 = second["bbox"]
    horizontal = max(0.0, min(ax1, bx1) - max(ax0, bx0))
    vertical = max(0.0, min(ay1, by1) - max(ay0, by0))
    min_width = max(min(ax1 - ax0, bx1 - bx0), 1.0)
    min_height = max(min(ay1 - ay0, by1 - by0), 1.0)
    return horizontal / min_width >= 0.35 and vertical / min_height >= 0.55


def _pdf_page_text(page: fitz.Page) -> str:
    """Extract visible lines while resolving stale, overlapping revision layers.

    Some resume editors leave an older text layer beneath replacement text. A normal
    ``get_text`` call interleaves both versions into unreadable words. When two lines
    substantially occupy the same rectangle, retain the darker (visually dominant)
    line. Legitimate same-row columns are preserved because their boxes do not overlap.
    """
    candidates: list[dict] = []
    for block in page.get_text("dict", sort=True).get("blocks", []):
        for line in block.get("lines", []):
            spans = [span for span in line.get("spans", []) if span.get("text", "").strip()]
            text = "".join(span.get("text", "") for span in spans).strip()
            if not text:
                continue
            weight = sum(max(len(span.get("text", "")), 1) for span in spans)
            luminance = sum(
                _color_luminance(int(span.get("color", 0)))
                * max(len(span.get("text", "")), 1)
                for span in spans
            ) / max(weight, 1)
            candidates.append({"text": text, "bbox": tuple(line["bbox"]), "luminance": luminance})

    kept: list[dict] = []
    rejected: list[dict] = []
    for candidate in candidates:
        conflicts = [item for item in kept if _overlapping_alternative(candidate, item)]
        if not conflicts:
            kept.append(candidate)
            continue
        darkest = min(
            [candidate, *conflicts], key=lambda item: (item["luminance"], -len(item["text"]))
        )
        for conflict in conflicts:
            kept.remove(conflict)
            if conflict is not darkest:
                rejected.append(conflict)
        if candidate is not darkest:
            rejected.append(candidate)
        kept.append(darkest)

    # A stale layer can contain an extra wrapped line with no direct replacement.
    # Drop it when it immediately continues a rejected line in the same ink color.
    kept = [
        item
        for item in kept
        if not any(
            abs(item["luminance"] - old["luminance"]) < 1
            and old["bbox"][1] < item["bbox"][1] <= old["bbox"][3] + 12
            and max(
                0.0,
                min(item["bbox"][2], old["bbox"][2]) - max(item["bbox"][0], old["bbox"][0]),
            )
            / max(min(item["bbox"][2] - item["bbox"][0], old["bbox"][2] - old["bbox"][0]), 1.0)
            >= 0.35
            for old in rejected
        )
    ]

    kept.sort(key=lambda item: (round(item["bbox"][1], 1), item["bbox"][0]))
    rows: list[list[dict]] = []
    for item in kept:
        if rows and abs(rows[-1][0]["bbox"][1] - item["bbox"][1]) <= 1.5:
            rows[-1].append(item)
        else:
            rows.append([item])
    return "\n".join(
        "   ".join(part["text"] for part in sorted(row, key=lambda item: item["bbox"][0]))
        for row in rows
    )


def _validate_docx_archive(path: Path) -> None:
    try:
        with zipfile.ZipFile(path) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_DOCX_ENTRIES:
                raise ResumeError("This DOCX contains too many embedded items.")
            expanded = sum(entry.file_size for entry in entries)
            if expanded > MAX_DOCX_EXPANDED_BYTES:
                raise ResumeError("This DOCX expands beyond the safe processing limit.")
            names = {entry.filename for entry in entries}
            if "word/document.xml" not in names:
                raise ResumeError("This file is not a readable DOCX document.")
            if any(name.endswith("vbaProject.bin") for name in names):
                raise ResumeError("Macro-enabled documents are not supported.")
    except ResumeError:
        raise
    except zipfile.BadZipFile as exc:
        raise ResumeError("This DOCX is corrupted or unreadable.") from exc


def _extract_docx(path: Path) -> str:
    _validate_docx_archive(path)
    try:
        document = Document(path)
        paragraphs = [paragraph.text for paragraph in document.paragraphs]
        cells = [cell.text for table in document.tables for row in table.rows for cell in row.cells]
        return "\n".join(paragraphs + cells)
    except Exception as exc:
        raise ResumeError(
            "This DOCX could not be read. Try exporting it again or enter details manually."
        ) from exc


def extract_text(path: Path, file_type: str) -> str:
    if file_type == ".pdf":
        text = _extract_pdf(path)
    elif file_type == ".docx":
        text = _extract_docx(path)
    else:
        text = path.read_text(encoding="utf-8")
    normalized = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    normalized = normalized.replace("\uf0b7", "•").strip()
    if not normalized:
        raise ResumeError("No readable text was found. Try another file or enter details manually.")
    if len(normalized) > MAX_TEXT_CHARACTERS:
        raise ResumeError("This document contains too much text. Use a shorter resume.")
    return normalized


async def process_upload(upload: UploadFile, max_bytes: int) -> tuple[str, str]:
    filename = Path(upload.filename or "").name
    extension = Path(filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ResumeError("Upload a PDF, DOCX, or TXT resume.")

    data = await upload.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ResumeError(f"The file is larger than the {max_bytes // (1024 * 1024)} MB limit.")
    if not data:
        raise ResumeError("The uploaded file is empty.")
    file_type = _detect_type(data, extension)

    with tempfile.TemporaryDirectory(prefix="careerquest-resume-") as temp_dir:
        path = Path(temp_dir) / f"resume{file_type}"
        path.write_bytes(data)
        text = await run_in_threadpool(extract_text, path, file_type)
    return filename, text
