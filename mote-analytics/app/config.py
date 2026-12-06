"""Runtime configuration for mote-analytics loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass

PLACEHOLDER_API_KEYS = frozenset(
    {
        "",
        "clave",
        "tu_gemini_api_key_aqui",
        "your_gemini_api_key",
        "your_api_key",
        "change_me",
        "changeme",
        "none",
        "null",
    }
)


def _get_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _get_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    """Immutable configuration snapshot for analytical layers and LLM client."""

    service_name: str = "mote-analytics"
    service_version: str = "1.0.0"

    # Capa 1: Beta-Binomial Bayesian estimation
    alert_threshold: float = 0.25
    prior_effective_weight: float = 20.0
    credible_interval_level: float = 0.95
    anonymity_min_n: int = 5

    # Capa 2: Segment classification
    min_responses: int = 5
    alert_probability_threshold: float = 0.70

    # Capa 4: LLM narrative & strict numeric verifier
    llm_provider: str = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    llm_temperature: float = 0.2
    llm_timeout_seconds: float = 10.0
    llm_max_output_tokens: int = 1500
    numeric_tolerance_pct: float = 0.5

    @property
    def has_valid_gemini_key(self) -> bool:
        key = self.gemini_api_key.strip()
        return key.lower() not in PLACEHOLDER_API_KEYS

    @property
    def llm_enabled(self) -> bool:
        return self.llm_provider.strip().lower() == "gemini" and self.has_valid_gemini_key


def load_settings() -> Settings:
    """Read current environment variables into a Settings instance."""
    return Settings(
        alert_threshold=_get_float("ALERT_THRESHOLD", 0.25),
        prior_effective_weight=_get_float("PRIOR_EFFECTIVE_WEIGHT", 20.0),
        credible_interval_level=_get_float("CREDIBLE_INTERVAL_LEVEL", 0.95),
        anonymity_min_n=_get_int("ANONYMITY_MIN_N", 5),
        min_responses=_get_int("MIN_RESPONSES", 5),
        alert_probability_threshold=_get_float("ALERT_PROBABILITY_THRESHOLD", 0.70),
        llm_provider=os.getenv("LLM_PROVIDER", "gemini").strip().lower() or "gemini",
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
        or "gemini-3.5-flash-lite",
        gemini_base_url=os.getenv(
            "GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"
        ).rstrip("/"),
        llm_temperature=_get_float("LLM_TEMPERATURE", 0.2),
        llm_timeout_seconds=_get_float("LLM_TIMEOUT_SECONDS", 10.0),
        llm_max_output_tokens=_get_int("LLM_MAX_OUTPUT_TOKENS", 1500),
        numeric_tolerance_pct=_get_float("NUMERIC_TOLERANCE_PCT", 0.5),
    )
