"""One command for the core data: download O*NET, build careers.db, load BLS pay and outlook.

Run from backend:  python scripts/setup_data.py
Safe to run again at any time; it rebuilds careers.db from the files on disk. If you have
added job postings, run scripts/build_posting_index.py again afterwards.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_career_db import DEFAULT_BLS_CSV, DEFAULT_SOURCE  # noqa: E402
from download_onet import URL, download  # noqa: E402

from app.careers.build import OnetSourceError, build_career_db  # noqa: E402
from app.careers.outlook import BlsSourceError  # noqa: E402
from app.core.config import get_settings  # noqa: E402

BLS_STEPS = """\
BLS pay and outlook are missing ({csv} was not found).
The app still works: trails use O*NET job zones and cards show no pay.
To add them:
  1. In a browser (BLS often blocks scripts), download two files into data/raw/bls/:
     - Employment Projections Table 1.2 (.xlsx): https://www.bls.gov/emp/tables.htm
     - OEWS national estimates (.xlsx, in the "National" zip): https://www.bls.gov/oes/tables.htm
  2. python scripts/build_bls.py
  3. python scripts/setup_data.py"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="O*NET CSV zip or folder (downloaded when missing)")
    parser.add_argument("--target", type=Path, default=Path(get_settings().career_db_path))
    parser.add_argument("--bls", type=Path, default=DEFAULT_BLS_CSV)
    args = parser.parse_args()

    if not args.source.exists():
        print(f"Downloading O*NET to {args.source} ...")
        try:
            download(URL, args.source)
        except (OSError, ValueError) as exc:
            print(f"The O*NET download failed: {exc}")
            print("Download 'All files' as CSV from https://www.onetcenter.org/database.html, "
                  f"save the zip as {args.source}, and run this again.")
            return 1
    else:
        print(f"Using O*NET files at {args.source}")

    try:
        counts = build_career_db(args.source, args.target, args.bls)
    except (OnetSourceError, BlsSourceError) as exc:
        print(str(exc))
        return 1
    print(f"Built {args.target}")
    for table, count in counts.items():
        print(f"  {table}: {count:,}")

    if not counts.get("tasks"):
        print("No O*NET task statements were loaded (task_statements.csv missing or unreadable), "
              "so \"A typical week includes\" will be hidden. Everything else works.")
    print()
    if "occupation_outlook" in counts:
        print(f"BLS pay and outlook loaded for {counts['occupation_outlook']:,} occupations.")
    else:
        print(BLS_STEPS.format(csv=args.bls))
    print()
    print("Core data is ready. Start the backend and open the app.")
    print("Optional extras (see README): job postings, the résumé classifier, the embedder.")
    print("To check the model connection: python scripts/check_models.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
