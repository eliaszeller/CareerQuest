.PHONY: backend frontend test check career-data

# Run each target from the repo root. Python targets need the backend virtual environment
# active (see README, step 3). Build the data (make career-data) before make backend.

career-data:
	cd backend && python scripts/setup_data.py

backend:
	cd backend && python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

frontend:
	cd frontend && npm run dev -- --host 127.0.0.1

test:
	cd backend && pytest
	cd frontend && npm run test:unit

# What CI runs for the backend besides pytest: lint, and every generated contract.
check:
	cd backend && ruff check .
	cd backend && python scripts/export_character_contract.py --check
	cd backend && python scripts/export_career_contract.py --check
	cd backend && python scripts/export_survey_contract.py --check
	cd backend && python scripts/export_pathways_contract.py --check
	cd backend && python scripts/check_guidance.py --check
