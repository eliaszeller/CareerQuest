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

The design and the API contract are in [pathways-design.md](pathways-design.md), with the v2
changes in [pathways-v2.md](pathways-v2.md). Part 1 of v2 (the fixes from
[the first stress test](testing/stress-test-1.md)) is built in the backend; Part 2 is not.
This section records how the backend implements it. The logic is in `backend/app/pathways/` and does not
import FastAPI; `app/api/pathways.py` only opens the database and passes requests along.

### Routes

All under `/api/v1/pathways`. Schemas are in `app/schemas/pathways.py`.

| Route | Returns |
| --- | --- |
| `POST /destinations` | Ranked career cards (pay, entry education, outlook, reasons in words). Search matches whole words in titles and alternate titles. A searched-for job above `max_education` comes back with `over_limit: true`. With no search, field, profile or survey it returns a general list and `generic: true` |
| `POST /trails` | The occupation card, one to three trails (green, blue, black), each priced under the four "where you study" options, plus `higher_runs`, assumptions and sources. Optional `living: "home"` leaves living costs out (`living_counted: false`); optional `custom_tuition` adds a `my_school` cost row |
| `POST /advisor` | A recommended trail with 3 or 4 points that cite numbered facts. Every point is a sentence the server built; `generated_by` says whether the model or the template chose them. Takes `living` and `custom_tuition` too |
| `POST /courses/read-text` | Courses found in pasted text (`method`: `pattern` or `text_model`), with `dropped`: how many the 40-course limit left out |
| `POST /courses/read-image` | Courses read from a PNG, JPG or WebP screenshot of at most 5 MB (`method`: `vision_model`), always with a "check this list against your screen" warning |
| `POST /courses/advise` | A verdict for every course, a schedule within the credit target with every unscheduled course listed in `schedule.skipped` and the reason, fixed questions for the school advisor, and cautions |

The routes that read `careers.db` return 503 with build instructions when it is missing. The
two reader routes do not need the database. An unknown occupation code returns 404.

### Data

| File | What it holds |
| --- | --- |
| `backend/app/data/bls_occupations.csv` | BLS pay percentiles, growth, openings, entry education, experience and training per six-digit SOC. Written by `scripts/build_bls.py`; commit it (not in the repo yet: see the README, step 4). Loaded into the `occupation_outlook` table of `careers.db` |
| `backend/app/data/education_costs.v1.json` | 2025-26 sticker prices per year by school type (College Board), room and board, and wide planning ranges for certificate, master's, professional and doctoral study marked `"estimate": true`. No range starts at $0 |
| `backend/app/data/route_overrides.v1.json` | Routes for 36 six-digit SOC codes where the generic template would be wrong: 14 written out (nurses, electricians, plumbers, teachers, lawyers, physicians and others), 18 specialties that share the physician or teacher route, and 4 that add licence steps to the generic trails. It holds no durations and no comparisons between trails in its names, taglines, pros or cons: the engine writes those. Stage fields are documented at the top of `app/pathways/trails.py` |
| `backend/app/data/course_keywords.v1.json` | Course-title words and department codes mapped to O\*NET skill and knowledge names; phrases in which a keyword is not the course's subject ("nursing home"); and the humanities fields that make "X in <field>" a course in that field. Used by the template course advice and as the baseline a model's verdict is checked against |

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
`generic: true`.

**Text comes from the numbers.** The templates and the overrides file hold only wording that
is true whatever the student has already done. The engine writes the rest from what is left:
the name of a paced degree ("About 2 more years, full-time"), the "left for you" tagline and
its "about N more years of school", the workload line (one phrase per remaining stage) and
the pros and cons that compare trails ("the soonest first paycheck in the field of these
trails", "the lowest tuition", "the least demanding pace"). A comparison is only written when
it is strictly true against every other trail on both ends of its range.
`tests/test_pathways_trail_properties.py` sweeps every override, education level, completed
years value and training type and checks the text against the numbers.

**Times.** `years_to_start` is the time to the first paid work in the field, so a paid
residency or apprenticeship counts as the start. `years_to_full_pay` is given when pay is a
trainee's at first (it runs to the end of the residency or apprenticeship) and is null
otherwise. Routes with an application cycle carry an `application` stage. It is normally done
during the stage before it and then adds no time; once that stage is behind the student it
shows 0 to 1 year, because we cannot know whether they have applied.

**Effort.** `effort_rank` (1 = least demanding) ranks the trails returned together by the
time-weighted load of their remaining stages (part-time 1, full-time 2, accelerated or
professional school 3, a working gap 1) plus a step for competitive entry. Trails that ask
the same share a rank. "Easiest" means the lowest rank; on a tie, the trail with less school
left.

**Costs.** Associate and certificate stages are priced at the community college rate under
every study option, with a note saying so. Under "start at a community college" the first
two undergraduate years use the community college price. Living costs are a switch of their
own: `living: "campus"` (the default) counts room and board for every unpaid school year
under every option, `living: "home"` counts none and sets `living_counted: false` with a
note. When no undergraduate years are left, the four options give the same total and each
row says so. `custom_tuition` adds a `my_school` row that prices undergraduate stages at the
student's own figure. Graduate, professional and certificate tuition is a labelled estimate
range that never starts at $0.

### Fallbacks

| Missing | What happens |
| --- | --- |
| `bls_occupations.csv` | Entry education comes from the O\*NET job zone (1-2 high school, 3 associate, 4 bachelor's, 5 graduate), pay from job postings if those are built, otherwise `pay: null`. `outlook` is null. The general destination list is ordered by title and says pay is not built |
| Job postings | Nothing changes for pathways when BLS is loaded |
| Model off (the default: `TEXT_MODEL_URL` empty), unreachable, or its answer fails the checks | The advisor's take and course advice are chosen by rules from the same server-built sentences (`generated_by: "template"`). Pasted course lists use the pattern parser only. Screenshot reading returns an empty list with a warning that says to paste text |
| scikit-learn | Profile-text matching is skipped; search, fields and the survey still rank |

### What the model may and may not do

The model never writes a sentence a student reads. The first stress test got 17 of 35 bad
replies past the text filters, so the filters were replaced by reply shapes that cannot
carry a claim. The three prompts and the reason for each rule are in
`app/pathways/prompts.py`; code reads only the named fields of a reply and looks every id up
in what the server sent.

- **Advisor's take** (`advisor.py`): the server builds numbered reasons, each a sentence
  assembled from the trail numbers and tied to one trail. The model returns
  `{"recommended_trail", "reasons": [ids]}`. The answer falls back to the template when the
  trail id is unknown, the pick is the worst trail on what the student asked for (slowest for
  "fastest", dearest for "cheapest", most demanding for "easiest"), any reason id is unknown
  or belongs to another trail, or fewer than three different reasons are left. The sentence
  that says how the pick stands on the student's preference always leads.
- **Course reader** (`course_reader.py`): titles under 120 characters that look like titles
  (no prices, addresses, phone numbers or instructions), credits from 0 to 12 or dropped, at
  most 40 courses with the rest counted in `dropped`, duplicates removed. For pasted text a
  title is kept only if at least half its words are in the text, a code only if it is
  written like a code and appears there, and a credit value only if it is on a line with
  that course. A screenshot has no text to check against, so its list always carries a
  "check this list against your screen" warning.
- **Course advice** (`courses.py`): courses the student ticked as required never reach the
  model; they are returned as `required` and scheduled first. For the rest the model returns
  `{"id", "verdict", "builds": [fact ids]}` per course. A pick is dropped when its id or a
  fact id is not one we sent, a priority or good verdict cites no fact, or the verdict is
  more than one step from the keyword template's. Code writes the reason from the fact
  names, builds the schedule in priority order and uses fixed questions and cautions. If
  fewer than half of the courses keep a valid model verdict, the whole answer comes from the
  template.

`tests/test_pathways_grounding.py` replays every reply from section 3 of the stress report.

### Tests

Service tests (`tests/test_pathways_*.py` except `_api`, `tests/test_bls_outlook.py`,
`tests/test_text_model.py`) do not import FastAPI and use a fake model function. Among them,
`test_pathways_trail_properties.py` is the sweep of the trail engine,
`test_pathways_course_reader.py` holds every registrar format from the stress report with its
expected parse, and `test_pathways_grounding.py` replays the model replies that got past the
old checks. Route tests are in `tests/test_pathways_api.py`. `tests/fixtures/bls_mini.csv` holds test-only BLS values
for the three sample occupations. After changing `app/schemas/pathways.py`, run
`python scripts/export_pathways_contract.py`.
