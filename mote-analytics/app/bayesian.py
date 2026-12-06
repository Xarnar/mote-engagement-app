"""Layer 1 — Beta-Binomial Bayesian estimation, Wilson reference CI, and hybrid anonymity."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
from scipy.stats import beta as beta_dist
from scipy.stats import norm

DimensionName = Literal["comprehension", "affective"]
RESTRICTED_MODALITIES = ("aula", "distancia")
ALL_MODALITIES = ("aula", "distancia", "no_especificado")


def _round4(value: float) -> float:
    return round(float(value), 4)


def _round2(value: float) -> float:
    return round(float(value), 2)


@dataclass(frozen=True)
class BetaPrior:
    """Beta(alpha, beta) prior specification for one binary dimension."""

    alpha: float
    beta: float
    source: str
    effective_weight: float
    historical_rate: float | None = None
    historical_trials: int = 0
    historical_successes: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "alpha": _round4(self.alpha),
            "beta": _round4(self.beta),
            "mean": _round4(self.alpha / (self.alpha + self.beta)),
            "effectiveWeight": _round4(self.effective_weight),
            "source": self.source,
            "historicalRate": (
                _round4(self.historical_rate)
                if self.historical_rate is not None
                else None
            ),
            "historicalTrials": self.historical_trials,
            "historicalSuccesses": self.historical_successes,
        }


def build_empirical_prior(
    course_history: dict[str, Any] | None,
    dimension: DimensionName,
    effective_weight: float = 20.0,
) -> BetaPrior:
    """Build a Beta(alpha_0, beta_0) prior from courseHistory.

    Rules (MoTE-2 design):
    - First session (no courseHistory or closedSessionsCount == 0): weakly
      informative uniform prior Beta(1, 1).
    - Session >= 2 with prior quick responses: empirical mean rate p_0 from
      courseHistory scaled to effective weight M (default 20 pseudo-observations),
      so alpha_0 = M * p_0 and beta_0 = M * (1 - p_0), keeping p_0 clipped away
      from exact 0/1 to ensure a proper Beta distribution.
    - Session >= 2 without any historical quick responses (trials == 0): falls
      back to Beta(1, 1).
    """
    if effective_weight <= 0:
        raise ValueError("effective_weight must be positive")

    if not course_history:
        return BetaPrior(
            alpha=1.0,
            beta=1.0,
            source="uniform_first_session",
            effective_weight=2.0,
        )

    closed_sessions = int(course_history.get("closedSessionsCount") or 0)
    if closed_sessions <= 0:
        return BetaPrior(
            alpha=1.0,
            beta=1.0,
            source="uniform_first_session",
            effective_weight=2.0,
        )

    bp = course_history.get("bayesianPrior") or {}
    dim_prior = bp.get(dimension) or {}
    totals = course_history.get("totals") or {}

    successes: int | None = None
    trials: int = 0
    raw_rate: float | None = None

    if dim_prior.get("trials") is not None and int(dim_prior["trials"]) > 0:
        trials = int(dim_prior["trials"])
        successes = int(dim_prior.get("successes") or 0)
        successes = max(0, min(successes, trials))
        raw_rate = successes / trials
    elif totals.get("totalQuickResponses") and int(totals["totalQuickResponses"]) > 0:
        trials = int(totals["totalQuickResponses"])
        count_key = (
            "incomprehensionCount"
            if dimension == "comprehension"
            else "negativeAffectCount"
        )
        successes = max(0, min(int(totals.get(count_key) or 0), trials))
        raw_rate = successes / trials
    elif dim_prior.get("alpha") is not None and dim_prior.get("beta") is not None:
        a = float(dim_prior["alpha"])
        b = float(dim_prior["beta"])
        if a > 0 and b > 0 and (a + b) > 2.0:
            raw_rate = (
                float(dim_prior["meanRate"])
                if dim_prior.get("meanRate") is not None
                else a / (a + b)
            )
            trials = max(1, int(round(a + b - 2.0)))
            successes = max(0, min(int(round(a - 1.0)), trials))

    if raw_rate is None or trials <= 0:
        return BetaPrior(
            alpha=1.0,
            beta=1.0,
            source="uniform_no_prior_responses",
            effective_weight=2.0,
        )

    # Keep alpha_0 and beta_0 strictly positive (proper Beta) at boundary rates 0 or 1.
    eps = min(0.01, 0.5 / effective_weight)
    clamped_rate = float(np.clip(raw_rate, eps, 1.0 - eps))
    alpha_0 = effective_weight * clamped_rate
    beta_0 = effective_weight * (1.0 - clamped_rate)

    return BetaPrior(
        alpha=alpha_0,
        beta=beta_0,
        source="empirical_course_history",
        effective_weight=effective_weight,
        historical_rate=raw_rate,
        historical_trials=trials,
        historical_successes=successes if successes is not None else 0,
    )


def wilson_interval(
    k: int,
    n: int,
    confidence: float = 0.95,
) -> dict[str, float | None]:
    """Compute the Wilson score confidence interval for a binomial proportion."""
    if n < 0:
        raise ValueError("n must be non-negative")
    if n == 0:
        return {
            "lower": 0.0,
            "upper": 1.0,
            "center": 0.5,
            "width": 1.0,
            "level": confidence,
        }

    k_clamped = max(0, min(int(k), int(n)))
    p_hat = k_clamped / n
    z = float(norm.ppf(1.0 - (1.0 - confidence) / 2.0))
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p_hat + z2 / (2.0 * n)) / denom
    half_width = (
        z * float(np.sqrt((p_hat * (1.0 - p_hat) / n) + (z2 / (4.0 * n * n)))) / denom
    )
    lower = max(0.0, center - half_width)
    upper = min(1.0, center + half_width)
    return {
        "lower": _round4(lower),
        "upper": _round4(upper),
        "center": _round4(center),
        "width": _round4(upper - lower),
        "level": confidence,
    }


def estimate_beta_binomial(
    k: int,
    n: int,
    prior: BetaPrior,
    threshold: float = 0.25,
    credible_level: float = 0.95,
) -> dict[str, Any]:
    """Compute posterior Beta(alpha_0 + k, beta_0 + n - k) summaries and Wilson CI."""
    if n < 0:
        raise ValueError("n must be non-negative")
    if not (0.0 < credible_level < 1.0):
        raise ValueError("credible_level must be in (0, 1)")

    k_clamped = max(0, min(int(k), int(n)))
    failures = max(0, int(n) - k_clamped)

    alpha_post = prior.alpha + k_clamped
    beta_post = prior.beta + failures

    dist = beta_dist(alpha_post, beta_post)
    tail = (1.0 - credible_level) / 2.0
    ci_low, ci_high = dist.ppf([tail, 1.0 - tail])
    posterior_mean = float(dist.mean())
    prob_above_threshold = float(dist.sf(threshold))
    raw_rate = (k_clamped / n) if n > 0 else 0.0

    wilson = wilson_interval(k_clamped, n, confidence=credible_level)

    return {
        "observedSuccesses": k_clamped,
        "observedTrials": int(n),
        "rawRate": _round4(raw_rate),
        "rawPct": _round2(raw_rate * 100.0),
        "prior": prior.to_dict(),
        "posterior": {
            "alpha": _round4(alpha_post),
            "beta": _round4(beta_post),
        },
        "posteriorMean": _round4(posterior_mean),
        "posteriorMeanPct": _round2(posterior_mean * 100.0),
        "credibleInterval95": {
            "lower": _round4(float(ci_low)),
            "upper": _round4(float(ci_high)),
            "lowerPct": _round2(float(ci_low) * 100.0),
            "upperPct": _round2(float(ci_high) * 100.0),
            "width": _round4(float(ci_high - ci_low)),
            "level": credible_level,
        },
        "threshold": _round4(threshold),
        "thresholdPct": _round2(threshold * 100.0),
        "probAboveThreshold": _round4(prob_above_threshold),
        "probAboveThresholdPct": _round2(prob_above_threshold * 100.0),
        "wilsonInterval95": {
            **wilson,
            "lowerPct": _round2(float(wilson["lower"]) * 100.0),
            "upperPct": _round2(float(wilson["upper"]) * 100.0),
        },
    }


def apply_hybrid_anonymity(
    modality_breakdown: dict[str, dict[str, Any]] | None,
    min_n: int = 5,
) -> tuple[dict[str, dict[str, Any]], dict[str, float] | None]:
    """Mask percentages and counts for 'aula'/'distancia' when n < min_n.

    Returns (sanitized_breakdown, modality_gap_or_none).
    modalityGap ('distancia' - 'aula') is only exposed when both subgroups meet min_n.
    """
    source = modality_breakdown or {}
    sanitized: dict[str, dict[str, Any]] = {}

    keys = list(ALL_MODALITIES) + [k for k in source.keys() if k not in ALL_MODALITIES]
    for mod in keys:
        entry = source.get(mod) or {}
        n_mod = max(0, int(entry.get("quickResponsesCount") or 0))
        k_comp = max(0, min(int(entry.get("incomprehensionCount") or 0), n_mod))
        k_aff = max(0, min(int(entry.get("negativeAffectCount") or 0), n_mod))
        activities_count = max(0, int(entry.get("activitiesCount") or 0))
        unique_participants = max(0, int(entry.get("uniqueParticipants") or 0))

        is_restricted = mod in RESTRICTED_MODALITIES
        hidden = is_restricted and n_mod < min_n

        if hidden:
            sanitized[mod] = {
                "quickResponsesCount": n_mod,
                "hiddenForAnonymity": True,
                "incomprehensionCount": None,
                "incomprehensionRate": None,
                "incomprehensionPct": None,
                "negativeAffectCount": None,
                "negativeAffectRate": None,
                "negativeAffectPct": None,
                "activitiesCount": activities_count,
                "uniqueParticipants": unique_participants,
            }
        else:
            comp_rate = (k_comp / n_mod) if n_mod > 0 else 0.0
            aff_rate = (k_aff / n_mod) if n_mod > 0 else 0.0
            sanitized[mod] = {
                "quickResponsesCount": n_mod,
                "hiddenForAnonymity": False,
                "incomprehensionCount": k_comp,
                "incomprehensionRate": _round4(comp_rate),
                "incomprehensionPct": _round2(comp_rate * 100.0),
                "negativeAffectCount": k_aff,
                "negativeAffectRate": _round4(aff_rate),
                "negativeAffectPct": _round2(aff_rate * 100.0),
                "activitiesCount": activities_count,
                "uniqueParticipants": unique_participants,
            }

    aula = sanitized.get("aula")
    distancia = sanitized.get("distancia")
    modality_gap: dict[str, float] | None = None
    if (
        aula
        and distancia
        and not aula["hiddenForAnonymity"]
        and not distancia["hiddenForAnonymity"]
        and aula["quickResponsesCount"] >= min_n
        and distancia["quickResponsesCount"] >= min_n
    ):
        incomp_delta = distancia["incomprehensionRate"] - aula["incomprehensionRate"]
        aff_delta = distancia["negativeAffectRate"] - aula["negativeAffectRate"]
        modality_gap = {
            "incomprehensionDelta": _round4(incomp_delta),
            "incomprehensionDeltaPct": _round2(incomp_delta * 100.0),
            "negativeAffectDelta": _round4(aff_delta),
            "negativeAffectDeltaPct": _round2(aff_delta * 100.0),
        }

    return sanitized, modality_gap
