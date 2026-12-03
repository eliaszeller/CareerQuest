# CareerQuest

**Build your character. Explore your future. Plan your next move.**

CareerQuest is a gamified career exploration app for people in high school, college, graduate or professional school, and the workforce. It aims to give you what a good school advisor would: which jobs suit you, the realistic routes to one of them with time and cost, and what to take next semester. You build a character from a resume or by hand, pick a destination, compare the trails that lead to it, bring your class options each term, and leave with a plan to take to your advisor.

Numbers come from data: O\*NET, the Bureau of Labor Statistics and published college prices. Every sentence of advice is assembled by the backend from that data. A language model, when one is connected, only chooses among those sentences, gives each course a verdict and reads course lists: it never supplies a number, a degree requirement, a school rule or wording of its own. With no model every feature still works, using built-in rules.

> **For grading: turn on the AI in one line.** After `cp .env.example .env` (step 2), paste the class key into `.env` as `TEXT_MODEL_API_KEY=<key from the class endpoints sheet>` and restart the backend. With only that key set, the app uses the class model (`cyankiwi/Qwen3.6-35B-A3B-AWQ-4bit` at `http://dobolyi.com:9001`) for the advisor's take, course advice, the plan chat and reading screenshots of course lists. `python scripts/check_models.py` (from `backend`) confirms the connection. Never put the key anywhere but `.env`.

## Current status (`main` branch)

What works today:

- **Character builder:** manual entry or PDF/DOCX/TXT resume upload. Every extracted item can be edited, removed and approved. Resume text is never stored.
- **Career survey:** 34 scored statements and 4 work-style questions, scored across 11 broad career fields (Technology, Engineering, Science and Arts were added), which feed the destination ranking. Answers that point nowhere get "we cannot tell yet", not a ranked list.
- **Destination:** search for a job, browse 11 fields, or let your profile and survey rank careers. Search matches whole words in job titles and alternate titles ("RN" finds Registered Nurses, never Electricians). Each card shows entry education and the reasons it ranked,, pay and outlook. A job you searched for that needs more schooling than the limit you set is still shown, marked. With nothing to go on, it shows a general list and says so.
- **Trail map:** up to three trails to the chosen career (green, blue, black) with stages, years until the first paid work in the field (and until full pay where a residency or apprenticeship comes first), and tuition and living costs under four "where you study" options. A rating means pace and competitiveness only. The names, the "what is left" line, the workload and the comparisons between trails are computed from the numbers, so they stay true when you have college years behind you. 36 occupations have hand-written routes or licence steps (14 written out, such as nurses, electricians, teachers, lawyers and physicians; 18 specialties that share the physician or teacher route; 4 with licence steps added to the typical route). The rest are labelled as typical routes. The API also prices a trail for living at home and at your own school's tuition (`living`, `custom_tuition`).
- **Semester check-in:** paste the classes on offer (or upload a screenshot, beta), tick the ones your program requires, and get a verdict per course, a schedule at your usual load with every skipped course explained, and questions for your school advisor. Lists without course codes (a high-school timetable) are accepted.
- **Advisor's take and course advice:** every sentence is assembled by the backend from the data. When a model is connected it only chooses among those sentences (and gives each course a verdict); otherwise a built-in rule chooses. The page says which.
- **What a counsellor adds (backend, v2 Part 2):** every trail returns ordered milestones with stable ids (always including "try it first" and "name a backup"), `credits_total` and `credits_per_term`; `/trails` returns `about` (O\*NET tasks, majors, two fallback jobs); course advice follows the life stage and names who to ask; `POST /pathways/chat` answers six questions from the plan's facts by code, refuses admission-chance, school-choice, aid, visa and essay questions with the right office, and runs a crisis check first. Majors, milestone wording and referrals are general guidance written by the team (`backend/app/data/majors.v1.json`, `milestones.v1.json`, `referrals.v1.json`), not yet reviewed by a counsellor.
- **Career data:** O\*NET 31.0 supplies skills, knowledge and tools for about 1,000 occupations. College Board supplies 2025-26 sticker prices.
- **My plan:** your next steps as flip cards, this term's schedule and questions for your advisor, saved in your browser, with a printable checklist sheet.
- **Sources page:** dataset credits and licenses (footer link).

Data and model setup:

- **Pay and outlook:** the BLS CSV is included. Run `python scripts/setup_data.py` to load it alongside O*NET into the local database. The December 1 local setup loaded 1,016 occupations and 982 pay/outlook records.
- **A model.** It is on as soon as the class key is in `.env` (see the grading note above). Without a key everything works except reading screenshots, which asks you to paste the list instead. Step 6 has the details.

Optional extras, not needed for the core app: LinkedIn job postings (the "Real-world check" panel), the resume classifier and the fine-tuned embedder.

Costs beyond a bachelor's degree are wide planning ranges, shown as estimates. See [Future improvements](#future-improvements). The plan for the next round of work is in [docs/pathways-v2.md](docs/pathways-v2.md), and the test report behind it in [docs/testing/stress-test-1.md](docs/testing/stress-test-1.md).

## First-time setup checklist

Do these in order. Steps 1 to 5 give you the working app. Step 6 connects a model and steps 7 to 9 are optional extras.

1. Install the prerequisites.
2. Get the code.
3. Install the backend.
4. Build the career data (one command), before you start anything.
5. Start the backend and the frontend, and open the app.
6. Optional: connect a model and check the connection.
7. Optional: add the LinkedIn job postings.
8. Optional: train the resume classifier.
9. Optional: download the fine-tuned embedder.

**Where to run things.** Every code block below starts from the repo root (the `CareerQuest` folder you cloned) and begins with the `cd` it needs. Python commands need the backend's virtual environment active in that terminal: after `cd backend`, run `source .venv/Scripts/activate` (macOS/Linux: `source .venv/bin/activate`).

### 1. Prerequisites

- **Python 3.10 or newer.** CI runs 3.12, so that is the safest choice. Python 3.14 is too new: `pydantic-core` fails to install on it.
- **Node.js 22 or newer.**
- **Git.** The examples below use Git Bash. PowerShell startup commands are also provided below.
- **A free Kaggle account**, only if you want the optional extras in steps 7 and 8.

### 2. Get the code

```bash
git clone https://github.com/eliaszeller/CareerQuest.git
cd CareerQuest
cp .env.example .env
```

`.env` works as copied, with the model off. To turn the model on, paste the class key into `TEXT_MODEL_API_KEY` (step 6).

### 3. Install the backend

```bash
cd backend
python -m venv .venv              # macOS/Linux: python3 -m venv .venv
source .venv/Scripts/activate     # macOS/Linux: source .venv/bin/activate
python -m pip install -e ".[dev,resume,career]"
```

If `python` is not found on Windows, use the launcher instead: `py -3 -m venv .venv` (or `py -3.12` to pick a version). The launcher only exists on Windows.

### 4. Build the career data (one command)

Do this before starting the server, or the first screen you see will say the career data isn't built.

```bash
cd backend
source .venv/Scripts/activate     # if this terminal does not have it active yet
python scripts/setup_data.py
```

This downloads the O\*NET database, builds `data/processed/careers.db` and, when `backend/app/data/bls_occupations.csv` exists, loads BLS pay and outlook from it. No Kaggle account is needed. If the O\*NET download is blocked, download `db_31_0_csv.zip` from onetcenter.org into `data/raw/onet/` (in the repo root, not in `backend`) and run the command again.

Running `setup_data.py` again at any time is safe, **but it rebuilds `careers.db` and that removes the job-posting tables**: if you have done step 7, run `python scripts/build_posting_index.py` again afterwards.

**Updating BLS data (optional):** the current CSV is already included. The following steps are for refreshing it from newer source spreadsheets; they are not required for a fresh installation. Keep source attribution and spot-check updated values.
1. Make the folder `data/raw/bls/` in the repo root (next to `backend`, not inside it). In a browser (BLS often blocks scripted downloads), save these two files into it:
   - **Employment Projections, Table 1.2** ("Occupational projections and worker characteristics") from https://www.bls.gov/emp/tables.htm. It downloads as one `.xlsx`, at the time of writing named `occupation.xlsx`.
   - **OEWS national estimates** from https://www.bls.gov/oes/tables.htm ("National", XLS). It downloads as a zip (named like `oesm24nat.zip`). Unzip it and copy the spreadsheet inside (named like `national_M2024_dl.xlsx`) into `data/raw/bls/`. The zip itself is not read.
2. Build the CSV and reload the data:

   ```bash
   cd backend
   python scripts/build_bls.py
   python scripts/setup_data.py
   ```

   `build_bls.py` tells the files apart by name ("national", "oes" or "oews" in the name is the OEWS file). If yours are named differently, pass `--projections <file> --oews <file>`.
3. Commit `backend/app/data/bls_occupations.csv` (small, public domain) so nobody else has to repeat this.

The BLS reader has only been run on small sample files, never on the real spreadsheets, so spot-check a few rows of the CSV against bls.gov before committing it.

### 5. Start the app

Terminal 1, the backend:

```bash
cd backend
source .venv/Scripts/activate
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Terminal 2, the frontend:

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1
```

Open http://127.0.0.1:5173 and keep both terminals running. API docs are at http://127.0.0.1:8000/docs.

### Windows PowerShell quick start

From the repository root, create the local environment and career database:

```powershell
Copy-Item .env.example .env
py -3.12 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -e "./backend[dev,resume,career]"
Push-Location backend
.venv/Scripts/python.exe scripts/setup_data.py
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Keep that terminal running. In a second PowerShell terminal, from the repository root:

```powershell
Set-Location frontend
npm install
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort
```

Open http://127.0.0.1:5173/. These commands avoid activation-policy changes. If `py` is unavailable, use an installed Python 3.12 executable for the environment-creation command. Copy `.env.example` only on first setup; preserve an existing `.env` containing your configuration.

### 6. Connect a model and check the connection (optional)

The model is **off until a key is set**: with no key the app uses its built-in rules and says so. A model on any server that accepts OpenAI-style `/v1/chat/completions` requests can choose the advisor's reasons, judge how relevant each course is and read course lists and screenshots. It never writes a sentence you are shown: it picks from sentences the backend built.

To use the class endpoint, set the key in `.env` in the repo root. The key is on the class endpoints sheet. Keep it in `.env` only, which is git-ignored; never commit it or paste it into chat. With the key set and `TEXT_MODEL_URL` left unset, the backend uses the class server and model; set `TEXT_MODEL_URL` and `TEXT_MODEL_NAME` only to use a different server.

```
TEXT_MODEL_API_KEY=<key from the class endpoints sheet>
```

Then check the connection and restart the backend:

```bash
cd backend
python scripts/check_models.py
```

With the model on, it makes one text call and one image call and prints `PASS` or `FAIL` with the reason for each. With the model off it prints that the model is off and stops, which is not an error. The December 1 local validation passed both checks against the class server. Run them again before any demo. See [Privacy and data](#privacy-and-data) for what is sent to that server.

**Turn on the class model (one line).** In `.env`: set `TEXT_MODEL_API_KEY` as above; run `python scripts/check_models.py`; restart the backend. `python scripts/eval_prompts.py` then measures every prompt against it.

To run a model on your own computer instead, install [Ollama](https://ollama.com), run `ollama pull qwen3:8b`, and set `TEXT_MODEL_URL=http://127.0.0.1:11434` and `TEXT_MODEL_NAME=qwen3:8b` with the key left empty. A text-only model handles the advisor's take and course advice; reading screenshots needs a model that accepts images. To switch the model off again, set `TEXT_MODEL_URL=` (empty).

### Optional extras

These add posted pay and example postings to the "Real-world check" panel, and resume suggestions. The core flow does not need them. **Rebuilding `careers.db` (step 4, including after adding the BLS file) removes the posting tables, so run step 7 again afterwards.**

### 7. LinkedIn job postings (optional)

Download [LinkedIn Job Postings (2023 - 2024)](https://www.kaggle.com/datasets/arshkon/linkedin-job-postings) from Kaggle and unzip it into `data/raw/linkedin/` (in the repo root). Only `postings.csv` is read. Then:

```bash
cd backend
python scripts/build_posting_index.py
```

This maps about 85% of postings to O\*NET occupations and takes a few minutes.

### 8. Resume classifier (optional)

Open the Kaggle notebook [Text-based Resume Filtering Tool](https://www.kaggle.com/code/hasanz9/text-based-resume-filtering-tool), download its "resume-dataset" input, and copy `Resume/Resume.csv` to `data/raw/resumes/Resume.csv` (in the repo root). Then:

```bash
cd backend
python scripts/train_resume_classifier.py
```

This writes `backend/models/resume_classifier.joblib`. Don't commit or share Resume.csv or the model.

### 9. Fine-tuned embedder (optional)

The trained model is too large for git, so it is meant to be published as a GitHub Release asset. The link below could not be checked from the machine this was written on: if it returns "not found", ask the team for the zip.

```bash
cd backend
curl -L -o careerquest-embedder.zip https://github.com/eliaszeller/CareerQuest/releases/download/mvp-model/careerquest-embedder.zip
python -m zipfile -e careerquest-embedder.zip models/
mv models/careerquest-embedder models/embedder
rm careerquest-embedder.zip
python -m pip install -e ".[finetune]"
python scripts/eval_retrieval.py --model models/embedder    # optional; needs steps 4 and 7 and build_finetune_pairs.py
```

You can also download the zip from the repo's Releases page. Unzip it, rename the `careerquest-embedder` folder to `embedder`, and move it into `backend/models/`. Check that `backend/models/embedder/config.json` exists, since a common mistake is ending up with one folder too many.

Restart the backend. The first resume upload afterwards takes about a minute while occupation vectors are cached. Without the embedder, resume suggestions fall back to TF-IDF.

**License:** the model is fine-tuned from `BAAI/bge-small-en-v1.5` (MIT) on pairs derived from the LinkedIn Job Postings dataset (arshkon, CC BY-SA 4.0) and O\*NET 31.0 (CC BY 4.0). Share it only under CC BY-SA 4.0, with credit to those sources.

To retrain it instead, run `python scripts/build_finetune_pairs.py` from `backend`. It writes four files to `data/processed/finetune/`. Run `notebooks/finetune_embedder.ipynb` on Google Colab with a GPU runtime and upload three of them: `corpus.jsonl`, `train.jsonl` and `eval.jsonl`. (The fourth, `skills.jsonl`, is for the optional `notebooks/lora_skill_extractor.ipynb`.) Training takes about 2 minutes on an A100 and 15 minutes on a free T4.

## Try the product

A 10-minute walkthrough once setup is done:

1. **Start both servers** (step 5) and open http://127.0.0.1:5173.
2. **Take the survey (optional).** Answer the statements. Your top career fields feed the destination ranking.
3. **Character.** Build your character by hand, or upload `backend/tests/fixtures/sample-resume.txt` (a made-up data-analytics student) or your own resume. Review and edit each extracted item, then approve.
4. **Destination.** Say whether you know the job, have a rough idea, or have no idea yet. That only changes what the screen leads with: the search box, the field chips, or a prompt to take the survey. Optionally add a target salary and the most schooling you are willing to do.
   - **Expect:** ranked career cards with entry education and the reasons each ranked, pay and outlook. With no profile, survey, search or field, you get a general list that is labelled as one.
5. **Trail map.** Pick a career to see its trails. Try "Registered Nurses", "Electricians" or "Lawyers" to see hand-written routes with exams, licences and application steps, and any other job to see a typical route.
   - **Expect:** green, blue and black trails with stages, years until the first paid work in the field, and costs. Change "Where you study" to reprice every trail. Below are the pay ladder with your target marked, the advisor's take, and the Real-world check panel.
6. **Semester check-in.** Paste the list of classes on offer, correct the list we read, tick any that are required for your program, and set your usual credit load.
   - **Expect:** a verdict for each course, a suggested schedule with your required courses first, the reason each other course was left out, questions to take to your school advisor, and cautions. We cannot see degree requirements, prerequisites or class times, and the page says so.
7. **My plan.** Your next steps as flip cards, this term's schedule and the questions for your advisor. **Print** gives a one-page checklist sheet.
8. **Sources.** Click **Data sources and credits** in the footer to see every dataset, its license and the required credits.

Your plan is saved in your browser, so the landing page offers to start the next semester's check-in when you come back. Nothing is stored on the server.

**When something is missing:**

| Missing | What you'll see |
| --- | --- |
| Career database (step 4) | Destinations, trails and course advice say the career data isn't built yet. |
| BLS file (step 4) | Trails still work, using O\*NET job zones for entry education. Cards show no pay or outlook, there is no pay ladder or salary check, and the general list says pay isn't built. |
| Model (step 6; off until the class key is set) | The advisor's take and course advice are chosen by the built-in rules and are labelled as such. Pasted course lists are read by pattern only. Screenshot reading asks you to paste text instead. |
| Job postings (step 7) | The Real-world check shows skills but "Not built" for postings and "Not enough data" for pay. |
| Resume classifier (step 8) | No resume categories in "Where your resume points". Occupation matches still appear. |
| Embedder (step 9) | Occupation matches use TF-IDF instead, so they are less accurate but still work. |
| Backend not running | Resume upload fails, and the data panels cannot load. Check that terminal 1 is still running. |

## Test

Backend, with the virtual environment active:

```bash
cd backend
pytest                                               # all backend tests, on small sample data (no real datasets needed)
ruff check .                                         # style problems and common bugs
python scripts/export_character_contract.py --check  # the frontend's character types still match the backend
python scripts/export_career_contract.py --check     # same check for the career data types
python scripts/export_survey_contract.py --check     # same check for the survey catalog and types
python scripts/export_pathways_contract.py --check   # same check for the destination, trail and check-in types
python scripts/check_guidance.py --check             # hand-written guidance holds no money, digits, dates or school names
```

Frontend:

```bash
cd frontend
npm run test:unit                                    # the frontend unit tests
npm run build                                        # type-checks the frontend and builds it, failing on any error
npx playwright install chromium                      # one-time: downloads the browser used for end-to-end tests
npm run test:e2e                                     # clicks through the app in a real browser
```

`npm run test:e2e` starts the backend itself, using the Python in `backend/.venv` (so step 3 must be done; set `CAREERQUEST_PYTHON` to use another interpreter). If a `--check` fails after you change a backend schema, run the same script without `--check` to regenerate the frontend types. CI runs ruff, pytest and all four `--check` scripts for the backend, and the unit tests and the build for the frontend, on every push.

### What has and has not been run

- **Run in CI.** GitHub Actions has run on this branch. The backend job passed: ruff, the full pytest suite including the API route tests in `tests/test_pathways_api.py`, and the career and pathways contract checks. In the frontend job the unit tests ran with 71 of 72 passing. That step failed, so the next one, `npm run build`, has not run yet.
- **Changed since that run.** The backend fixes for [the first stress test](docs/testing/stress-test-1.md) (trail text computed from the numbers, whole-word search, the new course reader, model replies that hold ids only) were written afterwards on a machine without FastAPI or `node_modules`. There the 262 service-layer tests that can run without FastAPI pass, including a sweep of every trail combination and a replay of every model reply that had got past the old checks. The route tests were updated for the new fields and checked line by line against the service layer, but FastAPI has not executed them since the change: the next CI run is their first. CI now also runs the character and survey contract checks, which it did not before.
- **Second backend pass.** Written on a machine without FastAPI. The service tests pass there, and the route tests in `tests/test_pathways_api.py` and `tests/test_survey.py` were executed against a small stand-in for FastAPI, not FastAPI itself: the next CI run is their first real run. The frontend's generated contracts must be regenerated for the new fields (`python scripts/export_pathways_contract.py` and `python scripts/export_survey_contract.py` from `backend`).
- **Not verified against external services:** `scripts/build_bls.py` on the real BLS spreadsheets; the optional embedder download. Local Windows setup, frontend/backend tests and browser tests have now been exercised. See the local validation notes below.

## Privacy and data

- Resume files are parsed on the computer running the backend and temporary files are deleted. The reviewed profile stays in your browser; you can download a JSON copy. Your saved plan lives in your browser's local storage and you can clear it from the landing page.
- **What is sent to the model server.** Nothing, unless you connect a model (step 6): it is off by default. With one connected, the backend sends it: for the advisor's take, the trail facts (destination, pay, trails, costs, your stage and completed college years, your preference and any priorities you chose) and your skills list; for "Why this could fit", the facts for that card with your skills, goal and priorities; for course advice, the destination and the code and title of each course you did not tick as required (not credits, not your completed courses, not your skills); a pasted course list only when the built-in reader finds fewer than two courses in it; and any course screenshot you upload. With the class endpoint that means a server outside your computer, over plain HTTP. Resume files themselves are not sent. Leave `TEXT_MODEL_URL` empty, or point it at a model on your own computer, to keep everything local. Course lists and screenshots are never written to disk or logs by the backend.
- The model API key belongs in `.env` only.
- Raw downloads (`data/raw/`), built databases and indexes (`data/processed/`), trained models (`backend/models/`), `.venv`, `node_modules` and `.env` are git-ignored. Never commit them, secrets or real resumes.
- Posting-derived files are CC BY-SA 4.0. O\*NET data is CC BY 4.0 and needs the attribution in [data/README.md](data/README.md). BLS data is public domain and is credited as the source. College prices are credited to the College Board.

More detail: [data/README.md](data/README.md) (sources, licenses, rebuild steps), [docs/career-data.md](docs/career-data.md) (routes and how the data is used), [docs/pathways-design.md](docs/pathways-design.md) (the destination, trail and check-in design and API contract), [docs/pathways-v2.md](docs/pathways-v2.md) (the v2 plan: Part 1, the fixes, is built in the backend; Part 2 is not), [docs/architecture.md](docs/architecture.md), [docs/career-survey-mvp.md](docs/career-survey-mvp.md) and [docs/character-builder-mvp.md](docs/character-builder-mvp.md).

## Future improvements

The main open items are below. Details and the reasons for each are in [docs/FUTURE_IMPROVEMENTS.md](docs/FUTURE_IMPROVEMENTS.md).

- **Check the hand-written routes:** have someone who knows each field review `backend/app/data/route_overrides.v1.json`, and widen it beyond the first 36 occupations.
- **Graduate and certificate costs:** these are wide planning ranges today. Replace them with published figures by program type.
- **Improve the course reader and chat prompts:** against the class model, the course reader falls back to the built-in reader 60% of the time and the chat 39% (see the December 1 validation below).
- **Refresh the data yearly:** rerun `scripts/build_bls.py` on each BLS release and update the College Board prices in `education_costs.v1.json`.
- **Survey mapping review:** check that the 7 survey categories in `backend/app/careers/families.py` point to sensible O\*NET occupations.
- **Wider use of the fine-tuned embedder:** it ranks resume suggestions today. Use it for role search and posting search too.
- **Validation:** hand-label about 200 postings to measure title-mapping precision and to check the embedder against independent labels.
- **Optional LoRA skill extractor:** `notebooks/lora_skill_extractor.ipynb` is ready to run but not wired into the app.
- **Browser tests:** add a Playwright scenario covering resume upload, then destination, trails, check-in and My plan.
- **Licensing:** confirm the Resume Dataset license. Keep posting-derived files under CC BY-SA 4.0.

## Local validation and submission checklist

The December 1 Windows validation passed 238 frontend tests, 570 backend tests (96% coverage), 41 property sweeps, TypeScript/production build, Ruff and all four API contract checks. All 22 desktop/mobile browser tests passed after the local fixes, including the complete planning journey, saved-plan return and Home navigation. Rerun with `npm run test:e2e`. Install the browser first with `npx playwright install chromium`. Model-off checks do not establish live GenAI connectivity.

Before submission:

- Configure the class model key only in the ignored `.env`, run `python scripts/check_models.py`, and demonstrate model-backed advice and screenshot reading. Never include secrets in the repository or export.
- Extract the final ZIP into a clean folder and follow this README to verify a reproducible startup. Exclude `.venv`, `node_modules`, private resumes, `.env`, and generated test output.
- Confirm instructor repository access, include any applicable testing keys through Canvas only, and preserve the original development history.
- Include the required presentation, team contributions, coding tools/models, sources, limitations and peer evaluations.

### Live model validation (December 1)

Text and vision connection checks passed against the class endpoint. Synthetic prompt evaluation: advisor 8/8 and course advice 6/6 validator passes; course reader 40% validator pass and 60% fallback; career-fit explanations 4/4 validator passes; chat 83% validator pass and 39% fallback. These results describe synthetic cases, not guaranteed production accuracy. Credentials remain in ignored server-side `.env`; `.env.*` variants and `class-endpoints*.txt` are ignored as well. The example environment file contains no credential.
