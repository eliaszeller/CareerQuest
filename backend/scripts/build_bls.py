"""Turn the two BLS downloads into backend/app/data/bls_occupations.csv.

Download both files in a browser (BLS often blocks scripts) and save them in data/raw/bls/:

  1. Employment Projections, Table 1.2 "Occupational projections and worker characteristics"
     (.xlsx) from https://www.bls.gov/emp/tables.htm
  2. OEWS national estimates (.xlsx, inside the "National" zip) from
     https://www.bls.gov/oes/tables.htm  (optional: adds the 10th to 90th pay percentiles)

Then run, from backend:  python scripts/build_bls.py
Commit the CSV it writes (small, public domain) and rebuild careers.db with setup_data.py.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.careers.outlook import BlsSourceError, build_bls_csv  # noqa: E402

RAW = Path(__file__).resolve().parents[2] / "data" / "raw" / "bls"
TARGET = Path(__file__).resolve().parents[1] / "app" / "data" / "bls_occupations.csv"


def find_inputs(folder: Path = RAW) -> tuple[Path | None, Path | None]:
    """Guess which file in ``folder`` is which from its name. Returns (projections, oews)."""
    files = sorted(p for p in folder.glob("*") if p.suffix.casefold() in (".xlsx", ".csv"))
    oews = [p for p in files if "national" in p.name.casefold() or "oes" in p.name.casefold()
            or "oews" in p.name.casefold()]
    projections = [p for p in files if p not in oews]
    return (projections[-1] if projections else None, oews[-1] if oews else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--projections", type=Path,
                        help="Employment Projections Table 1.2 (.xlsx or .csv)")
    parser.add_argument("--oews", type=Path, help="OEWS national file (.xlsx or .csv); optional")
    parser.add_argument("--target", type=Path, default=TARGET)
    parser.add_argument("--wage-cap", type=int, default=None,
                        help="annual wage that OEWS prints as '#'; read from the projections "
                             "table when it shows one")
    args = parser.parse_args()
    found_projections, found_oews = find_inputs() if RAW.is_dir() else (None, None)
    projections = args.projections or found_projections
    oews = args.oews or found_oews
    if projections is None:
        raise SystemExit(
            f"No projections file given and none found in {RAW}.\n"
            "Download Table 1.2 (.xlsx) from https://www.bls.gov/emp/tables.htm in a browser, "
            f"save it in {RAW}, and run this again (or pass --projections <file>).")
    try:
        counts = build_bls_csv(projections, oews, args.target, args.wage_cap)
    except BlsSourceError as exc:
        raise SystemExit(str(exc)) from exc
    print(f"Read {projections.name}" + (f" and {oews.name}" if oews else ""))
    print(f"Wrote {args.target}")
    print(f"  occupations: {counts['occupations']:,}")
    print(f"  with a median wage: {counts['with_median']:,}")
    print(f"  with pay percentiles: {counts['with_percentiles']:,}")
    print(f"  top-coded (shown as 'at least ${counts['wage_cap']:,}'): {counts['top_coded']:,}")
    if oews is None:
        print("No OEWS file: pay ladders will show the median only. Add the OEWS national "
              "file to data/raw/bls/ and run this again for the 10th to 90th percentiles.")
    print("Next: check a few rows against bls.gov, commit the CSV, then run "
          "python scripts/setup_data.py")
