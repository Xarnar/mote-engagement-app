"""Unit tests for the Monte Carlo simulation module (Sección 7.1)."""

from __future__ import annotations

import csv
import json
import math
from pathlib import Path

from simulation.run_simulation import (
    BIAS_ODDS_RATIOS,
    RESPONSE_RATES,
    TRUE_PROPORTIONS,
    SimulationConfig,
    export_results,
    run_all_scenarios,
    solve_biased_response_probs,
)


def test_solve_biased_response_probs_preserves_marginal_rate_and_odds_ratio() -> None:
    for true_p in TRUE_PROPORTIONS:
        for r in RESPONSE_RATES:
            for bias, target_or in BIAS_ODDS_RATIOS.items():
                r1, r0 = solve_biased_response_probs(true_p, r, target_or)
                assert 0.0 < r1 < 1.0
                assert 0.0 < r0 < 1.0
                marginal = true_p * r1 + (1.0 - true_p) * r0
                assert math.isclose(marginal, r, abs_tol=1e-9), (
                    f"Marginal mismatch for p={true_p}, r={r}, bias={bias}: {marginal}"
                )
                actual_or = (r1 / (1.0 - r1)) / (r0 / (1.0 - r0))
                assert math.isclose(actual_or, target_or, rel_tol=1e-6)


def test_full_432_scenario_grid_fast_run_and_export(tmp_path: Path) -> None:
    cfg = SimulationConfig(replications=100, seed=123)
    results, summary = run_all_scenarios(cfg)

    assert len(results) == 432
    assert summary["metadata"]["totalScenarios"] == 432
    assert summary["byPriorAlignment"]["aligned"]["smallNScenariosCount"] == 84
    assert summary["byPriorAlignment"]["shifted"]["smallNScenariosCount"] == 84
    assert summary["byPriorAlignment"]["first_session"]["smallNScenariosCount"] == 84

    for row in results:
        assert 0.0 <= row.mae_bayesian <= 1.0
        assert 0.0 <= row.coverage_95_bayesian <= 1.0
        assert 0.0 <= row.coverage_95_wilson <= 1.0
        assert 0.0 <= row.width_95_bayesian <= 1.0
        if row.true_above_threshold:
            assert row.false_alert_rate_bayesian is None
        else:
            assert row.missed_alert_rate_bayesian is None

    csv_path, json_path = export_results(results, summary, tmp_path, prefix="test_sim")
    assert csv_path.exists()
    assert json_path.exists()

    with csv_path.open("r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 432

    parsed = json.loads(json_path.read_text(encoding="utf-8"))
    assert len(parsed["scenarios"]) == 432
    assert "objective3GoalsAligned" in parsed
