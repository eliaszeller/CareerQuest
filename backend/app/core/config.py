from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# The course's model server. The app always uses it unless TEXT_MODEL_URL names another server.
CLASS_MODEL_URL = "http://dobolyi.com:9001"
CLASS_MODEL_NAME = "cyankiwi/Qwen3.6-35B-A3B-AWQ-4bit"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"), env_file_encoding="utf-8", extra="ignore"
    )

    app_name: str = "CareerQuest API"
    app_env: str = "development"
    app_host: str = "127.0.0.1"
    app_port: int = 8000
    # The address the README opens the app at. Requests reach the API through the Vite proxy.
    frontend_origin: str = "http://127.0.0.1:5173"
    database_url: str = "sqlite:///./careerquest.db"
    # Built offline by scripts/build_career_db.py; the API opens it read-only.
    career_db_path: str = str(
        Path(__file__).resolve().parents[3] / "data" / "processed" / "careers.db"
    )
    session_secret: str = "development-only-change-me"

    # The model is always on: an empty or missing URL or name means the class server and model.
    # A feature whose model call fails (no key, wrong key, server down) uses its built-in template.
    text_model_url: str = CLASS_MODEL_URL
    text_model_name: str = CLASS_MODEL_NAME
    # Sent as "Authorization: Bearer ..." when set. Lives in .env only; never commit it.
    text_model_api_key: str = ""
    # Read timeout. A model feature that gets no answer in this time falls back to its template.
    # Kept under the 20 seconds the browser waits, so the student gets the template answer
    # rather than a timeout (stress test C8).
    text_model_timeout_seconds: float = Field(default=15, gt=0, le=300)
    # For the test suite only, which must never call a real server. Not for normal use.
    text_model_enabled: bool = True
    image_model_url: str = "http://127.0.0.1:9006"
    image_model_name: str = "FLUX.2-klein-4B"
    tts_model_url: str = "http://127.0.0.1:9008"
    tts_model_name: str = "Chatterbox-Multilingual-V3"
    tts_enabled: bool = False

    # Written by scripts/build_posting_index.py; posting search falls back to titles without it.
    postings_index_path: str = str(
        Path(__file__).resolve().parents[3] / "data" / "processed" / "postings_index.joblib"
    )
    # Written by scripts/train_resume_classifier.py; suggestions are skipped without it.
    resume_model_path: str = str(
        Path(__file__).resolve().parents[2] / "models" / "resume_classifier.joblib"
    )

    # Fine-tuned in notebooks/finetune_embedder.ipynb; resume matching uses TF-IDF without it.
    embedder_model_path: str = str(Path(__file__).resolve().parents[2] / "models" / "embedder")

    max_upload_bytes: int = Field(default=5 * 1024 * 1024, ge=1)
    upload_temp_ttl_seconds: int = Field(default=900, ge=60, le=3600)

    @model_validator(mode="after")
    def _class_model_by_default(self) -> "Settings":
        """Keep the model on: blank URL or name lines fall back to the class server and model."""
        if not self.text_model_url.strip():
            self.text_model_url = CLASS_MODEL_URL if self.text_model_enabled else ""
        if self.text_model_url.rstrip("/") == CLASS_MODEL_URL and (
            not self.text_model_name.strip() or self.text_model_name == "Qwen3.6-35B-A3B"
        ):
            # "Qwen3.6-35B-A3B" was the old default name; the class server serves this one.
            self.text_model_name = CLASS_MODEL_NAME
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

