"""Monte Carlo simulation study comparing Bayesian Beta-Binomial, raw proportion,
and Wilson confidence interval across the 432 scenarios defined in Sección 7.1
of MoTE2_modulo_ciencia_de_datos_v2.docx.

Factors (3 x 4 x 4 x 3 x 3 = 432 scenarios):
- group_size in {20, 40, 80}
- response_rate in {0.2, 0.4, 0.6, 0.8}
- true_p in {0.05, 0.15, 0.30, 0.50}
- nonresponse_bias in {"none", "more_confused", "less_confused"}
- prior_alignment in {"aligned", "shifted", "first_session"}

Exports CSV (all scenarios) and JSON (metadata, thesis Objective 3 summary, and
scenario records) ready for Capítulo 5 analysis.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import math
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from scipy.special import betainc, betaincinv
from scipy.stats import norm

GROUP_SIZES: tuple[int, ...] = (20, 40, 80)
RESPONSE_RATES: tuple[float, ...] = (0.2, 0.4, 0.6, 0.8)
TRUE_PROPORTIONS: tuple[float, ...] = (0.05, 0.15, 0.30, 0.50)
NONRESPONSE_BIASES: tuple[str, ...] = ("none", "more_confused", "less_confused")
PRIOR_ALIGNMENTS: tuple[str, ...] = ("aligned", "shifted", "first_session")

BIAS_ODDS_RATIOS: dict[str, float] = {
    "none": 1.0,
    "more_confused": 2.0,
    "less_confused": 0.5,
}

Z_95: float = float(norm.ppf(0.975))


@dataclass(frozen=True)
class SimulationConfig:
    replications: int = 10000
    threshold: float = 0.25
    prob_threshold: float = 0.70
    prior_weight: float = 20.0
    min_responses: int = 5
    prior_segments: int = 6
    aligned_max_shift: float = 0.05
    shifted_magnitude: float = 0.20
    seed: int = 42
    group_sizes: tuple[int, ...] = GROUP_SIZES
    response_rates: tuple[float, ...] = RESPONSE_RATES
    true_proportions: tuple[float, ...] = TRUE_PROPORTIONS
    nonresponse_biases: tuple[str, ...] = NONRESPONSE_BIASES
    prior_alignments: tuple[str, ...] = PRIOR_ALIGNMENTS


@dataclass(frozen=True)
class ScenarioResult:
    scenario_id: int
    group_size: int
    response_rate: float
    expected_n: float
    true_p: float
    true_above_threshold: bool
    nonresponse_bias: str
    bias_odds_ratio: float
    response_prob_confused: float
    response_prob_not_confused: float
    prior_alignment: str
    prior_course_p: float | None
    replications: int
    valid_n_ge_1_count: int
    classifiable_n_ge_min_count: int
    mean_observed_n: float
    zero_response_rate: float
    insufficient_data_rate: float
    # Point estimation error (MAE over n >= 1)
    mae_bayesian: float
    mae_raw: float
    mae_wilson: float
    bayesian_beats_raw_mae: bool
    # 95% interval coverage (over n >= 1)
    coverage_95_bayesian: float
    coverage_95_raw_wald: float
    coverage_95_wilson: float
    # 95% interval mean width (over n >= 1)
    width_95_bayesian: float
    width_95_raw_wald: float
    width_95_wilson: float
    # Decision rates (over classifiable segments n >= min_responses)
    false_alert_rate_bayesian: float | None
    false_alert_rate_raw: float | None
    false_alert_rate_wilson: float | None
    missed_alert_rate_bayesian: float | None
    missed_alert_rate_raw: float | None
    missed_alert_rate_wilson: float | None


def solve_biased_response_probs(
    true_p: float,
    marginal_rate: float,
    odds_ratio: float,
) -> tuple[float, float]:
    """Solve for (r1, r0) = (P(resp | Y=1), P(resp | Y=0)) with exact odds ratio
    and exact marginal response probability: true_p * r1 + (1 - true_p) * r0 = marginal_rate.
    """
    if math.isclose(odds_ratio, 1.0, rel_tol=1e-12):
        return marginal_rate, marginal_rate

    a = (1.0 - true_p) * (odds_ratio - 1.0)
    b = (1.0 - true_p) + true_p * odds_ratio - marginal_rate * (odds_ratio - 1.0)
    c = -marginal_rate

    if abs(a) < 1e-14:
        r0 = -c / b
    else:
        disc = max(0.0, b * b - 4.0 * a * c)
        sqrt_disc = math.sqrt(disc)
        roots = [(-b + sqrt_disc) / (2.0 * a), (-b - sqrt_disc) / (2.0 * a)]
        valid = [r for r in roots if 0.0 <= r <= 1.0]
        r0 = valid[0] if valid else float(np.clip(marginal_rate, 0.0, 1.0))

    r1 = (odds_ratio * r0) / (1.0 + (odds_ratio - 1.0) * r0)
    return float(np.clip(r1, 0.0, 1.0)), float(np.clip(r0, 0.0, 1.0))


def _resolve_course_prior_p(
    true_p: float,
    prior_alignment: str,
    aligned_max_shift: float,
    shifted_magnitude: float,
) -> float | None:
    if prior_alignment == "first_session":
        return None
    if prior_alignment == "aligned":
        # Shift by up to aligned_max_shift (fixed magnitude away from boundary)
        shift = aligned_max_shift if true_p <= 0.25 else -aligned_max_shift
        return float(np.clip(true_p + shift, 0.01, 0.99))
    if prior_alignment == "shifted":
        # Shift by 20 pp crossing or opposing the 0.25 threshold
        shift = shifted_magnitude if true_p <= 0.20 else -shifted_magnitude
        return float(np.clip(true_p + shift, 0.01, 0.99))
    raise ValueError(f"Unknown prior_alignment: {prior_alignment}")


def _beta_ci_widths_dedup(
    alpha_post: np.ndarray,
    beta_post: np.ndarray,
) -> np.ndarray:
    """Compute exact 95% equal-tailed Beta credible interval widths via deduplication."""
    # Round to 8 decimals solely to collapse floating-point twin pairs.
    pairs = np.column_stack((np.round(alpha_post, 8), np.round(beta_post, 8)))
    unique_pairs, inverse_idx = np.unique(pairs, axis=0, return_inverse=True)
    u_a = unique_pairs[:, 0]
    u_b = unique_pairs[:, 1]
    u_low = betaincinv(u_a, u_b, 0.025)
    u_high = betaincinv(u_a, u_b, 0.975)
    u_width = u_high - u_low
    return u_width[inverse_idx]


def _round_opt(value: float | None, digits: int = 6) -> float | None:
    if value is None or math.isnan(value):
        return None
    return round(float(value), digits)


def simulate_scenario(
    scenario_id: int,
    *,
    group_size: int,
    response_rate: float,
    true_p: float,
    nonresponse_bias: str,
    prior_alignment: str,
    config: SimulationConfig,
    rng: np.random.Generator,
) -> ScenarioResult:
    """Run vectorized Monte Carlo simulation for a single factor combination."""
    reps = config.replications
    odds_ratio = BIAS_ODDS_RATIOS[nonresponse_bias]
    r1, r0 = solve_biased_response_probs(true_p, response_rate, odds_ratio)

    # Generate latent student comprehension states and biased responses
    n_confused = rng.binomial(group_size, true_p, size=reps)
    n_not_confused = group_size - n_confused
    k_obs = rng.binomial(n_confused, r1)
    n0_obs = rng.binomial(n_not_confused, r0)
    n_obs = k_obs + n0_obs

    # Build prior using ONLY previous course segments (no leakage of current segment)
    course_p = _resolve_course_prior_p(
        true_p,
        prior_alignment,
        config.aligned_max_shift,
        config.shifted_magnitude,
    )
    if prior_alignment == "first_session":
        alpha_0 = np.ones(reps, dtype=np.float64)
        beta_0 = np.ones(reps, dtype=np.float64)
    else:
        assert course_p is not None
        expected_seg_n = max(1, int(round(group_size * response_rate)))
        n_hist = max(int(round(config.prior_weight)), config.prior_segments * expected_seg_n)
        # Estimate historical course rate from independent prior segments
        # (with same nonresponse mechanism? Historical responses use unbiased baseline course rate
        # shifted by prior_alignment so prior misspecification factor is cleanly controlled).
        k_hist = rng.binomial(n_hist, course_p, size=reps)
        eps = min(0.01, 0.5 / config.prior_weight)
        p0_hat = np.clip(k_hist / float(n_hist), eps, 1.0 - eps)
        alpha_0 = config.prior_weight * p0_hat
        beta_0 = config.prior_weight * (1.0 - p0_hat)

    valid_mask = n_obs >= 1
    valid_count = int(np.sum(valid_mask))
    classifiable_mask = n_obs >= config.min_responses
    classifiable_count = int(np.sum(classifiable_mask))

    # Subset to n >= 1 for apples-to-apples point error and interval comparison
    k_v = k_obs[valid_mask].astype(np.float64)
    n_v = n_obs[valid_mask].astype(np.float64)
    a0_v = alpha_0[valid_mask]
    b0_v = beta_0[valid_mask]

    # --- Method 1: Bayesian Beta-Binomial ---
    a_post = a0_v + k_v
    b_post = b0_v + (n_v - k_v)
    bayes_mean = a_post / (a_post + b_post)
    mae_bayes = float(np.mean(np.abs(bayes_mean - true_p)))

    # Exact equal-tailed 95% CrI coverage via CDF inversion equivalence:
    # ppf(0.025) <= true_p <= ppf(0.975)  <=>  0.025 <= cdf(true_p) <= 0.975
    cdf_at_true = betainc(a_post, b_post, true_p)
    cov_bayes = float(np.mean((cdf_at_true >= 0.025) & (cdf_at_true <= 0.975)))
    width_bayes = float(np.mean(_beta_ci_widths_dedup(a_post, b_post)))

    # --- Method 2: Raw proportion (+ Wald 95% CI baseline) ---
    p_raw = k_v / n_v
    mae_raw = float(np.mean(np.abs(p_raw - true_p)))
    se_wald = np.sqrt(p_raw * (1.0 - p_raw) / n_v)
    wald_low = np.clip(p_raw - Z_95 * se_wald, 0.0, 1.0)
    wald_high = np.clip(p_raw + Z_95 * se_wald, 0.0, 1.0)
    cov_wald = float(np.mean((wald_low <= true_p) & (true_p <= wald_high)))
    width_wald = float(np.mean(wald_high - wald_low))

    # --- Method 3: Wilson 95% confidence interval ---
    z2 = Z_95 * Z_95
    denom = 1.0 + z2 / n_v
    wilson_center = (p_raw + z2 / (2.0 * n_v)) / denom
    wilson_half = Z_95 * np.sqrt((p_raw * (1.0 - p_raw) / n_v) + (z2 / (4.0 * n_v * n_v))) / denom
    wilson_low = np.clip(wilson_center - wilson_half, 0.0, 1.0)
    wilson_high = np.clip(wilson_center + wilson_half, 0.0, 1.0)
    mae_wilson = float(np.mean(np.abs(wilson_center - true_p)))
    cov_wilson = float(np.mean((wilson_low <= true_p) & (true_p <= wilson_high)))
    width_wilson = float(np.mean(wilson_high - wilson_low))

    # --- Alert decision metrics (evaluated on classifiable segments n >= min_responses) ---
    true_above = true_p > config.threshold
    fa_bayes = fa_raw = fa_wilson = None
    ma_bayes = ma_raw = ma_wilson = None

    if classifiable_count > 0:
        cls_in_valid = n_v >= config.min_responses
        prob_above = 1.0 - betainc(a_post[cls_in_valid], b_post[cls_in_valid], config.threshold)
        alert_bayes = prob_above >= config.prob_threshold
        alert_raw = p_raw[cls_in_valid] > config.threshold
        alert_wilson = wilson_low[cls_in_valid] > config.threshold

        if true_above:
            ma_bayes = float(np.mean(~alert_bayes))
            ma_raw = float(np.mean(~alert_raw))
            ma_wilson = float(np.mean(~alert_wilson))
        else:
            fa_bayes = float(np.mean(alert_bayes))
            fa_raw = float(np.mean(alert_raw))
            fa_wilson = float(np.mean(alert_wilson))

    return ScenarioResult(
        scenario_id=scenario_id,
        group_size=group_size,
        response_rate=response_rate,
        expected_n=round(group_size * response_rate, 2),
        true_p=true_p,
        true_above_threshold=true_above,
        nonresponse_bias=nonresponse_bias,
        bias_odds_ratio=odds_ratio,
        response_prob_confused=round(r1, 6),
        response_prob_not_confused=round(r0, 6),
        prior_alignment=prior_alignment,
        prior_course_p=round(course_p, 4) if course_p is not None else None,
        replications=reps,
        valid_n_ge_1_count=valid_count,
        classifiable_n_ge_min_count=classifiable_count,
        mean_observed_n=round(float(np.mean(n_obs)), 4),
        zero_response_rate=round(float(np.mean(n_obs == 0)), 6),
        insufficient_data_rate=round(float(np.mean(n_obs < config.min_responses)), 6),
        mae_bayesian=round(mae_bayes, 6),
        mae_raw=round(mae_raw, 6),
        mae_wilson=round(mae_wilson, 6),
        bayesian_beats_raw_mae=bool(mae_bayes < mae_raw),
        coverage_95_bayesian=round(cov_bayes, 6),
        coverage_95_raw_wald=round(cov_wald, 6),
        coverage_95_wilson=round(cov_wilson, 6),
        width_95_bayesian=round(width_bayes, 6),
        width_95_raw_wald=round(width_wald, 6),
        width_95_wilson=round(width_wilson, 6),
        false_alert_rate_bayesian=_round_opt(fa_bayes),
        false_alert_rate_raw=_round_opt(fa_raw),
        false_alert_rate_wilson=_round_opt(fa_wilson),
        missed_alert_rate_bayesian=_round_opt(ma_bayes),
        missed_alert_rate_raw=_round_opt(ma_raw),
        missed_alert_rate_wilson=_round_opt(ma_wilson),
    )


def _mean_non_null(values: list[float | None]) -> float | None:
    clean = [v for v in values if v is not None]
    if not clean:
        return None
    return round(float(np.mean(clean)), 6)


def build_summary(
    results: list[ScenarioResult],
    config: SimulationConfig,
    elapsed_seconds: float,
) -> dict[str, Any]:
    """Compute Chapter 5 aggregated comparison tables and Objective 3 goal checks."""
    by_prior: dict[str, Any] = {}
    for alignment in config.prior_alignments:
        subset = [r for r in results if r.prior_alignment == alignment]
        if not subset:
            continue
        small_n = [r for r in subset if r.expected_n < 20.0]
        no_bias = [r for r in subset if r.nonresponse_bias == "none"]
        beats_small_n = sum(1 for r in small_n if r.bayesian_beats_raw_mae)
        beats_all = sum(1 for r in subset if r.bayesian_beats_raw_mae)

        by_prior[alignment] = {
            "totalScenarios": len(subset),
            "smallNScenariosCount": len(small_n),
            "bayesianBeatsRawSmallNCount": beats_small_n,
            "bayesianBeatsRawSmallNRate": (
                round(beats_small_n / len(small_n), 4) if small_n else None
            ),
            "bayesianBeatsRawAllRate": round(beats_all / len(subset), 4),
            "meanMaeBayesian": round(float(np.mean([r.mae_bayesian for r in subset])), 6),
            "meanMaeRaw": round(float(np.mean([r.mae_raw for r in subset])), 6),
            "meanMaeWilson": round(float(np.mean([r.mae_wilson for r in subset])), 6),
            "noBiasCoverage95BayesianMean": (
                round(float(np.mean([r.coverage_95_bayesian for r in no_bias])), 6)
                if no_bias
                else None
            ),
            "noBiasCoverage95BayesianMin": (
                round(float(np.min([r.coverage_95_bayesian for r in no_bias])), 6)
                if no_bias
                else None
            ),
            "noBiasCoverage95WilsonMean": (
                round(float(np.mean([r.coverage_95_wilson for r in no_bias])), 6)
                if no_bias
                else None
            ),
            "noBiasCoverage95WilsonMin": (
                round(float(np.min([r.coverage_95_wilson for r in no_bias])), 6)
                if no_bias
                else None
            ),
            "noBiasCoverage95RawWaldMean": (
                round(float(np.mean([r.coverage_95_raw_wald for r in no_bias])), 6)
                if no_bias
                else None
            ),
            "meanWidth95Bayesian": round(
                float(np.mean([r.width_95_bayesian for r in subset])), 6
            ),
            "meanWidth95Wilson": round(
                float(np.mean([r.width_95_wilson for r in subset])), 6
            ),
            "meanWidth95RawWald": round(
                float(np.mean([r.width_95_raw_wald for r in subset])), 6
            ),
            "meanFalseAlertBayesian": _mean_non_null(
                [r.false_alert_rate_bayesian for r in subset]
            ),
            "meanFalseAlertRaw": _mean_non_null([r.false_alert_rate_raw for r in subset]),
            "meanFalseAlertWilson": _mean_non_null(
                [r.false_alert_rate_wilson for r in subset]
            ),
            "meanMissedAlertBayesian": _mean_non_null(
                [r.missed_alert_rate_bayesian for r in subset]
            ),
            "meanMissedAlertRaw": _mean_non_null([r.missed_alert_rate_raw for r in subset]),
            "meanMissedAlertWilson": _mean_non_null(
                [r.missed_alert_rate_wilson for r in subset]
            ),
            "meanInsufficientDataRate": round(
                float(np.mean([r.insufficient_data_rate for r in subset])), 6
            ),
        }

    by_bias: dict[str, Any] = {}
    for bias in config.nonresponse_biases:
        subset = [r for r in results if r.nonresponse_bias == bias]
        if not subset:
            continue
        by_bias[bias] = {
            "totalScenarios": len(subset),
            "meanMaeBayesian": round(float(np.mean([r.mae_bayesian for r in subset])), 6),
            "meanMaeRaw": round(float(np.mean([r.mae_raw for r in subset])), 6),
            "meanMaeWilson": round(float(np.mean([r.mae_wilson for r in subset])), 6),
            "meanCoverage95Bayesian": round(
                float(np.mean([r.coverage_95_bayesian for r in subset])), 6
            ),
            "meanCoverage95Wilson": round(
                float(np.mean([r.coverage_95_wilson for r in subset])), 6
            ),
            "meanCoverage95RawWald": round(
                float(np.mean([r.coverage_95_raw_wald for r in subset])), 6
            ),
            "meanFalseAlertBayesian": _mean_non_null(
                [r.false_alert_rate_bayesian for r in subset]
            ),
            "meanFalseAlertRaw": _mean_non_null([r.false_alert_rate_raw for r in subset]),
            "meanMissedAlertBayesian": _mean_non_null(
                [r.missed_alert_rate_bayesian for r in subset]
            ),
            "meanMissedAlertRaw": _mean_non_null([r.missed_alert_rate_raw for r in subset]),
        }

    aligned_stats = by_prior.get("aligned", {})
    cov_mean = aligned_stats.get("noBiasCoverage95BayesianMean")
    small_n_win_rate = aligned_stats.get("bayesianBeatsRawSmallNRate")

    return {
        "metadata": {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "elapsedSeconds": round(elapsed_seconds, 3),
            "totalScenarios": len(results),
            "replicationsPerScenario": config.replications,
            "totalSimulatedSegments": len(results) * config.replications,
            "alertThreshold": config.threshold,
            "alertProbabilityThreshold": config.prob_threshold,
            "priorEffectiveWeight": config.prior_weight,
            "priorSegments": config.prior_segments,
            "minResponses": config.min_responses,
            "alignedMaxShift": config.aligned_max_shift,
            "shiftedMagnitude": config.shifted_magnitude,
            "biasOddsRatios": BIAS_ODDS_RATIOS,
            "seed": config.seed,
            "alertDecisionRules": {
                "bayesian": f"n >= {config.min_responses} and P(p > {config.threshold} | data) >= {config.prob_threshold}",
                "raw": f"n >= {config.min_responses} and (k / n) > {config.threshold}",
                "wilson": f"n >= {config.min_responses} and wilson_lower_95 > {config.threshold}",
            },
        },
        "objective3GoalsAligned": {
            "coverageTarget": 0.90,
            "achievedMeanCoverageNoBias": cov_mean,
            "achievedMinCoverageNoBias": aligned_stats.get("noBiasCoverage95BayesianMin"),
            "meetsCoverageGoal": bool(cov_mean is not None and cov_mean >= 0.90),
            "smallNBeatsRawTarget": 0.80,
            "achievedSmallNBeatsRawRate": small_n_win_rate,
            "meetsSmallNMaeGoal": bool(
                small_n_win_rate is not None and small_n_win_rate >= 0.80
            ),
        },
        "byPriorAlignment": by_prior,
        "byNonresponseBias": by_bias,
        "scenarios": [asdict(r) for r in results],
    }


def run_all_scenarios(
    config: SimulationConfig,
) -> tuple[list[ScenarioResult], dict[str, Any]]:
    """Execute the full factorial grid and return scenario records + summary dict."""
    rng = np.random.default_rng(config.seed)
    start = time.perf_counter()

    grid = itertools.product(
        config.group_sizes,
        config.response_rates,
        config.true_proportions,
        config.nonresponse_biases,
        config.prior_alignments,
    )
    results: list[ScenarioResult] = []
    for idx, (n_group, resp_rate, true_p, bias, alignment) in enumerate(grid, start=1):
        results.append(
            simulate_scenario(
                scenario_id=idx,
                group_size=n_group,
                response_rate=resp_rate,
                true_p=true_p,
                nonresponse_bias=bias,
                prior_alignment=alignment,
                config=config,
                rng=rng,
            )
        )

    elapsed = time.perf_counter() - start
    summary = build_summary(results, config, elapsed)
    return results, summary


def export_results(
    results: list[ScenarioResult],
    summary: dict[str, Any],
    output_dir: Path,
    *,
    prefix: str = "simulation",
) -> tuple[Path, Path]:
    """Export simulation scenarios to CSV and aggregated summary+scenarios to JSON."""
    output_dir.mkdir(parents=True, exist_ok=True)
    csv_path = output_dir / f"{prefix}_scenarios.csv"
    json_path = output_dir / f"{prefix}_summary.json"

    fieldnames = list(asdict(results[0]).keys()) if results else []
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in results:
            writer.writerow(asdict(row))

    with json_path.open("w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    return csv_path, json_path


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Simulación Monte Carlo MoTE-2 (432 escenarios, Sección 7.1): "
            "compara Beta-Binomial bayesiano, proporción cruda e intervalo de Wilson."
        )
    )
    parser.add_argument(
        "--replications",
        type=int,
        default=10000,
        help="Número de repeticiones Monte Carlo por escenario (default: 10000).",
    )
    parser.add_argument(
        "--threshold",
        type=float,
        default=0.25,
        help="Umbral de atención tau (default: 0.25).",
    )
    parser.add_argument(
        "--prob-threshold",
        type=float,
        default=0.70,
        help="Umbral de probabilidad posterior P(p > tau) para alerta (default: 0.70).",
    )
    parser.add_argument(
        "--prior-weight",
        type=float,
        default=20.0,
        help="Peso efectivo M de la previa empírica en pseudo-observaciones (default: 20).",
    )
    parser.add_argument(
        "--prior-segments",
        type=int,
        default=6,
        help="Cantidad de segmentos previos simulados para estimar la previa empírica (default: 6).",
    )
    parser.add_argument(
        "--min-responses",
        type=int,
        default=5,
        help="Mínimo de respuestas n_min para clasificar un segmento (default: 5).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Semilla aleatoria reproducible (default: 42).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent / "results",
        help="Directorio de salida para CSV y JSON.",
    )
    parser.add_argument(
        "--prefix",
        type=str,
        default="simulation",
        help="Prefijo de archivos exportados (default: simulation).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    config = SimulationConfig(
        replications=args.replications,
        threshold=args.threshold,
        prob_threshold=args.prob_threshold,
        prior_weight=args.prior_weight,
        prior_segments=args.prior_segments,
        min_responses=args.min_responses,
        seed=args.seed,
    )
    results, summary = run_all_scenarios(config)
    csv_path, json_path = export_results(
        results, summary, args.output_dir, prefix=args.prefix
    )

    meta = summary["metadata"]
    goals = summary["objective3GoalsAligned"]
    print(
        f"Simulación completada: {meta['totalScenarios']} escenarios x "
        f"{meta['replicationsPerScenario']} repeticiones "
        f"({meta['totalSimulatedSegments']:,} segmentos) en {meta['elapsedSeconds']} s."
    )
    print(
        f"Metas Objetivo 3 (aligned): cobertura media sin sesgo = "
        f"{goals['achievedMeanCoverageNoBias']} (min={goals['achievedMinCoverageNoBias']}, "
        f"meta >= 0.90 -> {goals['meetsCoverageGoal']}); "
        f"MAE bayesiano < crudo en n<20 = {goals['achievedSmallNBeatsRawRate']} "
        f"(meta >= 0.80 -> {goals['meetsSmallNMaeGoal']})."
    )
    print(f"CSV exportado:  {csv_path}")
    print(f"JSON exportado: {json_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
