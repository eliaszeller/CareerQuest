# Career data

The backend reads a read-only SQLite file, `data/processed/careers.db`, built offline from
the O*NET 31.0 CSV files by `backend/scripts/build_career_db.py`. Resume files and text are
never written to it. See [data/README.md](../data/README.md) for sources, licenses and the
required attribution.

## Routes

| Route | Returns |
| --- | --- |
| `GET /api/v1/careers/search?q=data analyst` | Occupations whose official or alternate titles match: exact, then prefix, then contains |
| `GET /api/v1/careers/{soc}` (for example `15-2051.00`) | Description, alternate titles, job zone, essential skills, transferable skills, knowledge, software, related occupations |
| `GET /api/v1/careers/explore/{category}` | Occupations for a survey category (starter mapping in `app/careers/families.py`) |
| `POST /api/v1/careers/skills/normalize` | Maps resume skill labels such as "Excel" to O*NET names such as "Microsoft Excel" |

Every response includes a `source` object with the O*NET attribution. When the database is
not built, these routes return 503 with build instructions; the rest of the app still works.

## Skill types

- **Required:** essential skills with O*NET Importance 3.0 or higher (3 = "Important").
- **Transferable:** O*NET transferable skills, ranked by Importance.
- **Preferred:** O*NET software named in at least 5% of an occupation's job postings (Phase 3).

## Resume extraction

When `careers.db` exists, the resume extractor also recognizes O*NET software names
mentioned anywhere in the resume text (for example "Epic Systems", "AutoCAD"). Single-word
aliases match case-sensitively and everyday words such as "Word" or "Outlook" are skipped.

## Tests

`tests/fixtures/onet_mini/` holds a three-occupation sample in the exact O*NET 31.0 CSV
format. Tests build a temporary database from it and never use a real `careers.db`.
After changing `app/schemas/career.py`, run `python scripts/export_career_contract.py`.

## Resume screener (Phase 2)

`POST /api/v1/characters/extract` now returns an optional `career_suggestions` block, and
the import panel shows it as "Where your résumé points":

- **Category:** top 3 of the Resume Dataset's 24 categories with probabilities, from a
  TF-IDF + logistic-regression model trained by `scripts/train_resume_classifier.py`.
- **Occupations:** the 5 O*NET occupations whose titles, description, skills and software
  are closest to the resume text (TF-IDF cosine), plus starter occupations for the top
  category from `app/resume/categories.py`.

Both parts are optional. Without `careers.db` there are no occupations; without the model
there are no categories; with neither the field is `null`. Resume text is only used in
memory for the request. The approach adapts "Text-based Resume Filtering Tool" by Nivetha
Thangaraj, Hasan Zafar and Arian Riyahivafa (Kaggle, Apache 2.0); see `app/resume/training.py`
for what changed.

## Job postings (Phase 3)

`scripts/build_posting_index.py` adds the LinkedIn postings to `careers.db`:

- **Title mapping:** posting titles are normalized (seniority words, shifts and suffixes
  removed, light singularizing), matched exactly against O*NET alternate titles, then by
  TF-IDF similarity to each occupation's titles. Unmatched postings are dropped.
- **Market data:** per occupation, the posting count, annual USD salary percentiles
  (25th, median, 75th; at least 3 salaries) and preferred skills: O*NET software named
  in at least 5% of its postings.

New routes:

| Route | Returns |
| --- | --- |
| `GET /api/v1/careers/{soc}` | now includes `market` (null until postings are built) |
| `POST /api/v1/careers/postings/search` | Postings most similar to a query, optionally within one occupation; uses the TF-IDF index or falls back to title matching |
| `POST /api/v1/careers/gap` | For an occupation and the user's skills: required, transferable, software and preferred skills marked have or missing, plus a coverage score |

The Paths screen shows a "Real-world check" panel for the chosen role: the matched O*NET
occupation, postings analyzed, the middle-half pay range, skill match, skills to build and
three example postings. When pay data exists it replaces the illustrative salary on each
path card. Fit, time and cost on the cards remain illustrative.

## Explanations, roadmap gaps and fine-tuning (Phase 4)

**Grounded explanations.** `POST /api/v1/careers/explain` takes `{soc, skills, goal}`.
The server first collects numbered facts (F1, F2, ...) from `careers.db`: what the
occupation does, its job zone, the most important skills, posting counts and pay, the tools
employers name, and the user's skill gap. It sends only those facts to the local text model
(`TEXT_MODEL_URL`, an OpenAI-compatible server such as Qwen on port 9001) and asks for 3 to 5
points that each cite fact ids. Points that cite unknown facts, or quote a number not found
in the facts they cite, are dropped. If the model is off, unreachable or fewer than two
points survive, a fixed template built from the same facts is returned instead
(`generated_by: "template"`). The Paths screen shows this as "Why this could fit", with
citation chips and a "Facts used" list.

**Skill gaps in the roadmap.** The roadmap looks up the same skill gap for the chosen role.
When it finds missing skills, Days 1-7 asks you to check how often postings mention them and
Days 8-30 becomes "Build evidence for <top missing skill>". Without career data the roadmap
is unchanged.

**Sources page.** "Data sources and credits" in the footer lists every dataset, its license
and the required credit text.

**Fine-tuning.** See data/README.md for building the pairs. `notebooks/finetune_embedder.ipynb`
fine-tunes `BAAI/bge-small-en-v1.5` with in-batch negatives and reports Recall@5 on held-out
postings before and after. Put the result in `backend/models/embedder/` and install
`sentence-transformers`; résumé career suggestions then rank occupations with it instead of
TF-IDF. `notebooks/lora_skill_extractor.ipynb` is a stretch experiment that LoRA-tunes
Qwen2.5-0.5B-Instruct to list the tools a posting asks for.


## Pathways: destinations, trails and the semester check-in

The design and the API contract are in [pathways-design.md](pathways-design.md). This section
records how the backend implements it. The logic is in `backend/app/pathways/` and does not
import FastAPI; `app/api/pathways.py` only opens the database and passes requests along.

### Routes

All under `/api/v1/pathways`. Schemas are in `app/schemas/pathways.py`.

| Route | Returns |
| --- | --- |
| `POST /destinations` | Ranked career cards (pay, entry education, outlook, reasons in words). With no search, field, profile or survey it returns a general list and `generic: true` |
| `POST /trails` | The occupation card, one to three trails (green, blue, black), each priced under the four "where you study" options, plus `higher_runs`, assumptions and sources |
| `POST /advisor` | A recommended trail with 3 to 5 points that cite numbered facts; `generated_by` says whether the model or the template wrote it |
| `POST /courses/read-text` | Courses found in pasted text (`method`: `pattern` or `text_model`) |
| `POST /courses/read-image` | Courses read from a PNG, JPG or WebP screenshot of at most 5 MB (`method`: `vision_model`) |
| `POST /courses/advise` | A verdict for every course, a schedule within the credit target, questions for the school advisor and cautions |

The routes that read `careers.db` return 503 with build instructions when it is missing. The
two reader routes do not need the database. An unknown occupation code returns 404.

### Data

| File | What it holds |
| --- | --- |
| `backend/app/data/bls_occupations.csv` | BLS pay percentiles, growth, openings, entry education, experience and training per six-digit SOC. Written by `scripts/build_bls.py`; commit it (not in the repo yet: see the README, step 5). Loaded into the `occupation_outlook` table of `careers.db` |
| `backend/app/data/education_costs.v1.json` | 2025-26 sticker prices per year by school type (College Board), room and board, and wide planning ranges for certificate, master's, professional and doctoral study marked `"estimate": true` |
| `backend/app/data/route_overrides.v1.json` | Hand-written routes for about 35 six-digit SOC codes where the generic template would be wrong (nurses, electricians, plumbers, teachers, lawyers, physicians and others). Stage fields are documented at the top of `app/pathways/trails.py` |
| `backend/app/data/course_keywords.v1.json` | Course-title words and department codes mapped to O\*NET skill and knowledge names, for the template course advice |

BLS codes have six digits; O\*NET codes add a suffix. Each O\*NET occupation takes the BLS
row for its first seven characters (`15-2051.00` → `15-2051`), or failing that its broad
group (`13-1021.00` → `13-1020`), because a few BLS line items are broad groups. BLS prints
"at least" for very high wages: the CSV stores the cap with `top_coded = 1`, the API returns
`top_coded: true`, and the salary check never calls a target "beyond" a capped figure.

### Trails

`app/pathways/trails.py` is deterministic. A rating describes pace and competitiveness only;
cost never decides the colour. Tuition is counted by credits and living costs by calendar
years, so a lighter load shows the same tuition, more living costs and a later first
paycheck. College years already completed shorten undergraduate stages; a stage that is
fully covered is dropped; identical trails are merged (the blue one is kept); there is always
at least one trail with at least one stage. Trails built only from the generic table carry
`generic: true`. `years_to_start` adds up every stage before the first paycheck in the
field, so a physician's residency counts even though it is paid.

Two cost choices to know about. Associate and certificate stages are priced at the
community college rate under every study option, with a note saying so. Under "start at a
community college" the first two undergraduate years use the community college price and
their living costs are left out (shown as "not counted", not as free).

### Fallbacks

| Missing | What happens |
| --- | --- |
| `bls_occupations.csv` | Entry education comes from the O\*NET job zone (1-2 high school, 3 associate, 4 bachelor's, 5 graduate), pay from job postings if those are built, otherwise `pay: null`. `outlook` is null. The general destination list is ordered by title and says pay is not built |
| Job postings | Nothing changes for pathways when BLS is loaded |
| Model server off, unreachable, or its answer fails the checks | The advisor's take and course advice come from templates built on the same facts (`generated_by: "template"`). Pasted course lists use the pattern parser only. Screenshot reading returns an empty list with a warning that says to paste text |
| scikit-learn | Profile-text matching is skipped; search, fields and the survey still rank |

### What the model may and may not do

The three prompts and the reason for each rule are in `app/pathways/prompts.py`. Code checks
every answer again:

- **Advisor's take:** the trail must be one of the given ids; each point must cite known
  fact ids, quote only numbers found in the facts it cites (number words such as "three
  years" count), and must not promise an outcome. Fewer than two surviving points means the
  template answers.
- **Course reader:** titles under 120 characters, credits from 0 to 12 or dropped, at most
  40 courses, duplicates removed. For pasted text, a course is kept only if its title or
  code appears in the text.
- **Course advice:** courses the student ticked as required never reach the model; they are
  returned as `required` and scheduled first. For the rest, every id must be one we sent,
  reasons that talk about requirements or quote unknown numbers are discarded, `builds` must
  name real O\*NET skills, knowledge areas or tools, and the schedule is rebuilt in code to
  fit the credit target. If fewer than half of the courses keep a valid model verdict, the
  whole answer comes from the template.

### Tests

Service tests (`tests/test_pathways_*.py` except `_api`, `tests/test_bls_outlook.py`,
`tests/test_text_model.py`) do not import FastAPI and use a fake model function. Route tests
are in `tests/test_pathways_api.py`. `tests/fixtures/bls_mini.csv` holds test-only BLS values
for the three sample occupations. After changing `app/schemas/pathways.py`, run
`python scripts/export_pathways_contract.py`.
