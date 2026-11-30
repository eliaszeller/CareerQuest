"""Download the O*NET 31.0 CSV database (CC BY 4.0) into data/raw/onet/ at the repo root.

scripts/setup_data.py runs this for you, then builds careers.db.
"""

from __future__ import annotations

import argparse
import shutil
import urllib.request
import zipfile
from pathlib import Path

URL = "https://www.onetcenter.org/dl_files/database/db_31_0_csv.zip"
TARGET = Path(__file__).resolve().parents[2] / "data" / "raw" / "onet" / "db_31_0_csv.zip"


def download(url: str = URL, target: Path = TARGET) -> Path:
    """Save the O*NET CSV zip to ``target``. Raises OSError or ValueError when it fails."""
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part")
    request = urllib.request.Request(url, headers={"User-Agent": "CareerQuest data build"})
    with urllib.request.urlopen(request, timeout=120) as response, partial.open("wb") as out:
        shutil.copyfileobj(response, out)
    if not zipfile.is_zipfile(partial):
        partial.unlink()
        raise ValueError("The download was not a ZIP file. Download it manually from "
                         "https://www.onetcenter.org/database.html (CSV, All files).")
    partial.replace(target)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=URL)
    parser.add_argument("--target", type=Path, default=TARGET)
    args = parser.parse_args()
    try:
        saved = download(args.url, args.target)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc
    print(f"Saved {saved}")
