# Sample data (not O\*NET or BLS figures)

**Everything in this folder is sample data** for demos and for the browser and service
tests. It has the file layout of the O\*NET 31.0 CSV download, plus the task files and a
BLS-style CSV, so the real build scripts can read it unchanged.

- Occupation codes and titles are real O\*NET-SOC codes and titles.
- Descriptions, alternate titles, skill and knowledge ratings, software, related
  occupations and task statements are short, illustrative samples written for this fixture.
  They are not O\*NET's text or ratings.
- `bls_occupations.csv` holds round, made-up pay, growth and openings figures in the columns
  `scripts/build_bls.py` writes. They are **not** BLS figures. One occupation (General
  Internal Medicine Physicians) is top-coded, to show how "at least $X" is displayed.

Do not cite or reuse any figure here. The file `SAMPLE_DATA` marks the folder: a database
built from it names its source as "Sample data in the layout of the O\*NET 31.0 Database",
and its pay source as "Sample pay and outlook values (not BLS figures)", so the app's
sources panel says so too. Sentences inside the app that name BLS as the source of pay are
written for the real data and still say "BLS" when this fixture is loaded: say that it is
sample data wherever you show it.

## What is in it

Seven occupations a demo walks through, and ten more so that "If this doesn't work out" and
compare have sensible neighbours:

| Demo occupation | Code | Why it is here |
| --- | --- | --- |
| Data Scientists | 15-2051.00 | a typical bachelor's route |
| Registered Nurses | 29-1141.00 | hand-written route, competitive program entry, licence |
| Electricians | 47-2111.00 | apprenticeship, paid while training |
| General Internal Medicine Physicians | 29-1216.00 | professional school, residency, top-coded pay |
| Management Analysts | 13-1111.00 | "any major", recruiting milestones |
| Accountants and Auditors | 13-2011.00 | optional licence steps |
| Elementary School Teachers | 25-2021.00 | degree with a teaching licence |

Supporting: Licensed Practical Nurses, Medical Assistants, Physician Assistants, Market
Research Analysts, Bookkeeping Clerks, Teaching Assistants, Child, Family, and School Social
Workers, Plumbers, Construction Laborers, and Heating, Air Conditioning, and Refrigeration
Mechanics.

## Build a demo database from it

From `backend`, with the virtual environment active:

```bash
python scripts/setup_data.py --source tests/fixtures/onet_demo \
  --bls tests/fixtures/onet_demo/bls_occupations.csv --target ../data/processed/demo.db
CAREER_DB_PATH=../data/processed/demo.db python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The files were generated once from a short script and are edited by hand from here on.
