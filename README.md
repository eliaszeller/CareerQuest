# CareerQuest

**Build your character. Explore your future. Plan your next move.**

CareerQuest is a gamified career exploration app for people in high school, college, graduate or professional school, and the workforce. It aims to give you what a good school advisor would: which jobs suit you, the realistic routes to one of them with time and cost, and what to take next semester. You build a character from a résumé or by hand, pick a destination, compare the trails that lead to it, bring your class options each term, and leave with a plan to take to your advisor.

Numbers come from data: O\*NET, the Bureau of Labor Statistics and published college prices. A language model can explain and compare, and read a course list, but it never supplies a number, a degree requirement or a school rule. Every model feature also works with the model switched off.

## Current status (`everett-career-paths` branch)

What works today:

- **Character builder:** manual entry or PDF/DOCX/TXT résumé upload. Every extracted item can be edited, removed and approved. Résumé text is never stored.
- **Career survey:** 30 statements scored across 7 broad career fields, which feed the destination ranking.
- **Destination:** search for a job, browse 11 fields, or let your profile and survey rank careers. Each card shows pay, entry education, outlook and the reasons it ranked. With nothing to go on, it shows a general list and says so.
- **Trail map:** up to three trails to the chosen career (green, blue, black) with stages, years until the first paycheck in the field, and tuition and living costs under four "where you study" options. A rating means pace and competitiveness only. About 35 licensed or apprenticeship occupations (nurses, electricians, teachers, lawyers, physicians and others) have hand-written routes with their exams and licences; the rest are labelled as typical routes.
- **Semester check-in:** paste the classes on offer (or upload a screenshot, beta), tick the ones your program requires, and get a verdict per course, a schedule at your usual load, and questions for your school advisor.
- **Advisor's take and course advice:** written by the model when one is connected, otherwise by a built-in template. The page says which.
- **Real career data:** O\*NET 31.0 supplies skills, knowledge and tools for about 1,000 occupations. BLS supplies pay percentiles, projected growth, openings and typical entry education. College Board supplies 2025-26 sticker prices.
- **Roadmap:** a 12-action, 90-day plan that targets your real skill gaps.
- **Sources page:** dataset credits and licenses (footer link).

Optional extras, no longer needed for the core app: LinkedIn job postings (the "Real-world check" panel), the résumé classifier and the fine-tuned embedder.

Still illustrative: the simulation. Costs beyond a bachelor's degree are wide planning ranges, shown as estimates. See [Future improvements](#future-improvements).

## First-time setup checklist

Do these in order. Steps 1 to 5 give you the working app. Step 6 connects a model and steps 7 to 9 are optional extras.

1. Install the prerequisites (below).
2. Clone the repo and switch to the `everett-career-paths` branch.
3. Set up the backend.
4. Set up the frontend, start both, and open the app.
5. Build the career data (one command).
6. Connect a model and check the connection (optional).
7. Optional: add the LinkedIn job postings.
8. Optional: train the résumé classifier.
9. Optional: download the fine-tuned embedder.

### 1. Prerequisites

- **Python 3.12.** Use 3.12 specifically: Python 3.14 fails to install `pydantic-core`.
- **Node.js 22 or newer.**
- **Git.** On Windows, use Git Bash for every command below.
- **A free Kaggle account**, only if you want the optional extras in steps 7 and 8.

### 2. Get the code

```bash
git clone https://github.com/eliaszeller/CareerQuest.git
cd CareerQuest
git checkout everett-career-paths
cp .env.example .env
```

### 3. Backend

```bash
cd backend
py -3.12 -m venv .venv            # macOS/Linux: python3.12 -m venv .venv
source .venv/Scripts/activate     # macOS/Linux: source .venv/bin/activate
python -m pip install -e ".[dev,resume,career]"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Leave this terminal running. In each new terminal, run `source .venv/Scripts/activate` from `backend` again before any `python` command. API docs are at http://127.0.0.1:8000/docs.

### 4. Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1
```

Open http://127.0.0.1:5173. Keep both terminals running.

### 5. Career data (one command)

From `backend`, with the venv active:

```bash
python scripts/setup_data.py
```

This downloads the O\*NET database, builds `data/processed/careers.db` and, when `backend/app/data/bls_occupations.csv` exists, loads BLS pay and outlook from it. No Kaggle account is needed. If the O\*NET download is blocked, download `db_31_0_csv.zip` from onetcenter.org into `data/raw/onet/` and run the command again.

**`backend/app/data/bls_occupations.csv` is not in the repo yet.** The branch was written on a machine that could not download the BLS spreadsheets, so until one teammate does the three steps below and commits the CSV, the script will say BLS pay and outlook are missing and the app shows no pay, no outlook and no pay ladder (details under "When something is missing"). One person does this once:

1. In a browser (BLS often blocks scripted downloads), save these two files into `data/raw/bls/`:
   - **Employment Projections, Table 1.2** ("Occupational projections and worker characteristics", `.xlsx`) from https://www.bls.gov/emp/tables.htm
   - **OEWS national estimates** (`.xlsx`, inside the "National" zip) from https://www.bls.gov/oes/tables.htm
2. Run `python scripts/build_bls.py`, then `python scripts/setup_data.py` again.
3. Commit `backend/app/data/bls_occupations.csv` (small, public domain) so nobody else has to repeat this.

Until then the app still runs: entry education comes from O\*NET job zones (labelled as an estimate), every trail is priced as usual, and cards show "Pay not available" and no outlook. The BLS reader has only been run on small sample files, never on the real spreadsheets, so spot-check a few rows of the CSV against bls.gov before committing it.

### 6. Connect a model and check the connection (optional)

The advisor's take, course advice and screenshot reading use a text-and-image model on any server that accepts OpenAI-style `/v1/chat/completions` requests. Without one, the app uses its built-in templates and says so.

To use the class endpoint, put these lines in `.env` in the repo root. The key is on the class endpoints sheet. Keep it in `.env` only, which is git-ignored; never commit it or paste it into chat.

```
TEXT_MODEL_URL=http://dobolyi.com:9001
TEXT_MODEL_NAME=cyankiwi/Qwen3.6-35B-A3B-AWQ-4bit
TEXT_MODEL_API_KEY=<key from the class endpoints sheet>
```

Then, from `backend`:

```bash
python scripts/check_models.py
```

It makes one text call and one image call and prints `PASS` or `FAIL` with the reason for each. The connection had not been run against the class server when this branch was written, so run this first on a real machine and before any demo, then restart the backend. See [Privacy and data](#privacy-and-data) for what is sent to that server.

To run a model on your own computer instead, install [Ollama](https://ollama.com), run `ollama pull qwen3:8b`, and set `TEXT_MODEL_URL=http://127.0.0.1:11434` and `TEXT_MODEL_NAME=qwen3:8b` with the key left empty. A text-only model handles the advisor's take and course advice; reading screenshots needs a model that accepts images. To switch the model off, set `TEXT_MODEL_URL=` (empty).

### Optional extras

These add posted pay and example postings to the "Real-world check" panel, and résumé suggestions. The core flow does not need them. Rebuilding `careers.db` with step 5 removes the posting tables, so run step 7 again afterwards.

### 7. LinkedIn job postings (optional)

Download [LinkedIn Job Postings (2023 - 2024)](https://www.kaggle.com/datasets/arshkon/linkedin-job-postings) from Kaggle and unzip it into `data/raw/linkedin/`. Only `postings.csv` is read. Then, from `backend`:

```bash
python scripts/build_posting_index.py
```

This maps about 85% of postings to O\*NET occupations and takes a few minutes.

### 8. Résumé classifier (optional)

Open the Kaggle notebook [Text-based Resume Filtering Tool](https://www.kaggle.com/code/hasanz9/text-based-resume-filtering-tool), download its "resume-dataset" input, and copy `Resume/Resume.csv` to `data/raw/resumes/Resume.csv`. Then, from `backend`:

```bash
python scripts/train_resume_classifier.py
```

This writes `backend/models/resume_classifier.joblib`. Don't commit or share Resume.csv or the model.

### 9. Fine-tuned embedder (optional)

The trained model is too large for git, so it's published as a GitHub Release asset. From `backend`, with the venv active:

```bash
curl -L -o careerquest-embedder.zip https://github.com/eliaszeller/CareerQuest/releases/download/mvp-model/careerquest-embedder.zip
python -m zipfile -e careerquest-embedder.zip models/
mv models/careerquest-embedder models/embedder
rm careerquest-embedder.zip
python -m pip install -e ".[finetune]"
python scripts/eval_retrieval.py --model models/embedder    # optional; needs steps 5 and 7 and build_finetune_pairs.py
```

You can also download the zip from the repo's Releases page. Unzip it, rename the `careerquest-embedder` folder to `embedder`, and move it into `backend/models/`. Check that `backend/models/embedder/config.json` exists, since a common mistake is ending up with one folder too many.

Restart the backend. The first résumé upload afterwards takes about a minute while occupation vectors are cached. Without the embedder, résumé suggestions fall back to TF-IDF.

**License:** the model is fine-tuned from `BAAI/bge-small-en-v1.5` (MIT) on pairs derived from the LinkedIn Job Postings dataset (arshkon, CC BY-SA 4.0) and O\*NET 31.0 (CC BY 4.0). Share it only under CC BY-SA 4.0, with credit to those sources.

To retrain it instead: from `backend`, run `python scripts/build_finetune_pairs.py`. Then run `notebooks/finetune_embedder.ipynb` on Google Colab with a GPU runtime, uploading `corpus.jsonl`, `train.jsonl` and `eval.jsonl` from `data/processed/finetune/`. It takes about 2 minutes on an A100 and 15 minutes on a free T4.

## Try the product

A 10-minute walkthrough once setup is done:

1. **Start both servers.** In Git Bash window 1, from `backend` with the venv active, run `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`. In window 2, from `frontend`, run `npm run dev -- --host 127.0.0.1`. Then open http://127.0.0.1:5173.
2. **Take the survey (optional).** Answer the 30 statements. Your top career fields feed the destination ranking.
3. **Character.** Build your character by hand, or upload `backend/tests/fixtures/sample-resume.txt` (a made-up data-analytics student) or your own résumé. Review and edit each extracted item, then approve.
4. **Destination.** Say whether you know the job, have a rough idea, or have no idea yet. That only changes what the screen leads with: the search box, the field chips, or a prompt to take the survey. Optionally add a target salary and the most schooling you are willing to do.
   - **Expect:** ranked career cards with pay, entry education, outlook and the reasons each ranked. With no profile, survey, search or field, you get a general list that is labelled as one.
5. **Trail map.** Pick a career to see its trails. Try "Registered Nurses", "Electricians" or "Lawyers" to see hand-written routes with exams and licences, and any other job to see a typical route.
   - **Expect:** green, blue and black trails with stages, years until the first paycheck in the field, and costs. Change "Where you study" to reprice every trail. Below are the pay ladder with your target marked, the advisor's take, and the Real-world check panel.
6. **Semester check-in.** Paste the list of classes on offer, correct the list we read, tick any that are required for your program, and set your usual credit load.
   - **Expect:** a verdict for each course, a suggested schedule with your required courses first, questions to take to your school advisor, and cautions. We cannot see degree requirements, prerequisites or class times, and the page says so.
7. **Advisor sheet.** One printable page with the destination, the trail, costs with sources, this term's picks and the questions.
8. **Roadmap.** The 12-action, 90-day plan follows the check-in. The optional simulation is reachable from the trail map.
9. **Sources.** Click **Data sources and credits** in the footer to see every dataset, its license and the required credits.

Your plan is saved in your browser, so the landing page offers to start the next semester's check-in when you come back. Nothing is stored on the server.

**When something is missing:**

| Missing | What you'll see |
| --- | --- |
| Career database (step 5) | Destinations, trails and course advice say the career data isn't built yet. |
| BLS file (step 5) | Trails still work, using O\*NET job zones for entry education. Cards show no pay or outlook, and the general list says pay isn't built. |
| Model server (step 6) | The advisor's take and course advice use the built-in templates and are labelled as such. Pasted course lists are read by pattern only. Screenshot reading asks you to paste text instead. |
| Job postings (step 7) | The Real-world check shows skills but "Not built" for postings and "Not enough data" for pay. |
| Résumé classifier (step 8) | No résumé categories in "Where your résumé points". Occupation matches still appear. |
| Embedder (step 9) | Occupation matches use TF-IDF instead, so they are less accurate but still work. |
| Backend not running | Résumé upload fails, and the data panels say the data isn't built yet. Check that window 1 is still running. |

## Test

Run these from the repo root, with the backend venv active for the Python lines:

```bash
cd backend
pytest                                               # runs all backend tests on small sample data (no real datasets needed)
ruff check .                                         # checks the Python code for style problems and common bugs
python scripts/export_character_contract.py --check  # confirms the frontend's character types still match the backend
python scripts/export_career_contract.py --check     # same check for the career data types
python scripts/export_survey_contract.py --check     # same check for the survey catalog and types
python scripts/export_pathways_contract.py --check   # same check for the destination, trail and check-in types
cd ../frontend
npm run test:unit                                    # runs the frontend unit tests
npm run build                                        # type-checks the frontend and builds it, failing on any error
npx playwright install chromium                      # one-time: downloads the browser used for end-to-end tests
npm run test:e2e                                     # clicks through the app in a real browser (needs the steps above)
```

If a `--check` fails after you change a backend schema, run the same script without `--check` to regenerate the types. CI runs the backend checks, the frontend unit tests and the build on every push.

**Not yet run:** the pathways code was written and reviewed on a machine without FastAPI or `node_modules`. The service-layer tests (`tests/test_pathways_*.py` except `_api`) pass, and the screens were walked through in a real browser against the service layer. But `tests/test_pathways_api.py`, the new frontend unit tests, `npm run build` and the Playwright specs in `frontend/e2e/` had never been executed when this branch was pushed. Run the block above once on a full install and fix what it reports before relying on them.

## Privacy and data

- Résumé files are parsed on the computer running the backend and temporary files are deleted. The reviewed profile stays in your browser; you can download a JSON copy. Your saved plan lives in your browser's local storage and you can clear it from the landing page.
- **What is sent to the model server.** When a model is connected (step 6), the backend sends it the facts for the advisor's take and for "Why this could fit" together with your skills, goal and priorities, the course lists you paste, the courses you say you have completed, and any course screenshot you upload. With the class endpoint that means a server outside your computer, over plain HTTP. Résumé files themselves are not sent. Leave `TEXT_MODEL_URL` empty, or point it at a model on your own computer, to keep everything local. Course lists and screenshots are never written to disk or logs by the backend.
- The model API key belongs in `.env` only.
- Raw downloads (`data/raw/`), built databases and indexes (`data/processed/`), trained models (`backend/models/`), `.venv`, `node_modules` and `.env` are git-ignored. Never commit them, secrets or real résumés.
- Posting-derived files are CC BY-SA 4.0. O\*NET data is CC BY 4.0 and needs the attribution in [data/README.md](data/README.md). BLS data is public domain and is credited as the source. College prices are credited to the College Board.

More detail: [data/README.md](data/README.md) (sources, licenses, rebuild steps), [docs/career-data.md](docs/career-data.md) (routes and how the data is used), [docs/pathways-design.md](docs/pathways-design.md) (the destination, trail and check-in design and API contract), [docs/architecture.md](docs/architecture.md), [docs/career-survey-mvp.md](docs/career-survey-mvp.md) and [docs/character-builder-mvp.md](docs/character-builder-mvp.md).

## Future improvements

The main open items are below. Details and the reasons for each are in [docs/FUTURE_IMPROVEMENTS.md](docs/FUTURE_IMPROVEMENTS.md).

- **Check the hand-written routes:** have someone who knows each field review `backend/app/data/route_overrides.v1.json`, and widen it beyond the first 35 or so occupations.
- **Graduate and certificate costs:** these are wide planning ranges today. Replace them with published figures by program type.
- **Refresh the data yearly:** rerun `scripts/build_bls.py` on each BLS release and update the College Board prices in `education_costs.v1.json`.
- **Simulation:** still illustrative.
- **Survey mapping review:** check that the 7 survey categories in `backend/app/careers/families.py` point to sensible O\*NET occupations.
- **Wider use of the fine-tuned embedder:** it ranks résumé suggestions today. Use it for role search and posting search too.
- **Validation:** hand-label about 200 postings to measure title-mapping precision and to check the embedder against independent labels.
- **Optional LoRA skill extractor:** `notebooks/lora_skill_extractor.ipynb` is ready to run but not wired into the app.
- **Browser tests:** add a Playwright scenario covering résumé upload, then destination, trails, check-in and roadmap.
- **Licensing:** confirm the Resume Dataset license. Keep posting-derived files under CC BY-SA 4.0.
