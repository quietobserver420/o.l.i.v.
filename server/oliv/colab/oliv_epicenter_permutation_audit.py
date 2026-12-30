#!/usr/bin/env python3
"""
Phase 3B.2 — O.L.I.V. Google Colab Ultra Multi-Epicenter Wave-Interference
(`T' = 2E - T`) Shifted-Epicenter Permutation Null Audit Runner.

Loads `server/oliv/archives/h3_reference_catalogs.json`, evaluates palindromic
mirrors `T' = 2E - T` across the 14-epicenter lattice for any target epoch `T`
(default `2040` / `2046.75`), and runs `N` shifted-epicenter permutation trials
(`default N=1000`, scalable to `100,000` on Colab Ultra CPU/GPU) to compute
exact empirical p-values and Z-scores.
"""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import random
from typing import Any

EPICENTER_LATTICE_14: list[tuple[str, float]] = [
    ("E_2239BCE", -2238.0),
    ("E_522", 522.0),
    ("E_1054", 1054.0),
    ("E_1202", 1202.0),
    ("E_1290", 1290.0),
    ("E_1293", 1293.0),
    ("E_1656_5", 1656.5),
    ("E_1859", 1859.0),
    ("E_1902", 1902.0),
    ("E_1908", 1908.0),
    ("E_1933", 1933.0),
    ("E_1971", 1971.0),
    ("E_1973", 1973.0),
    ("E_1998", 1998.0),
]


def load_catalog_years(catalog_path: pathlib.Path) -> list[float]:
    data = json.loads(catalog_path.read_text(encoding="utf-8"))
    years: list[float] = []
    for node in data.get("nodes", []):
        yr = node.get("year")
        if isinstance(yr, (int, float)) and math.isfinite(yr):
            years.append(float(yr))
    return years


def run_shifted_epicenter_permutation_audit(
    forward_year: float,
    catalog_years: list[float],
    *,
    tolerance_years: float = 2.0,
    trials: int = 1000,
    shift_range_years: float = 120.0,
    seed: int = 2046,
) -> dict[str, Any]:
    epicenter_years = [e[1] for e in EPICENTER_LATTICE_14]
    observed_hits = 0
    mirrors: list[dict[str, Any]] = []
    for eid, e_yr in EPICENTER_LATTICE_14:
        t_mirror = 2.0 * e_yr - forward_year
        hits = sum(1 for y in catalog_years if abs(y - t_mirror) <= tolerance_years)
        observed_hits += hits
        mirrors.append(
            {
                "epicenterId": eid,
                "epicenterYear": e_yr,
                "mirrorYear": round(t_mirror, 4),
                "hits": hits,
            }
        )

    rng = random.Random(seed)
    ge_observed = 0
    sum_null = 0.0
    sum_sq_null = 0.0
    for _ in range(trials):
        t_hits = 0
        for e_yr in epicenter_years:
            shifted_e = e_yr + rng.uniform(-shift_range_years, shift_range_years)
            t_mirror = 2.0 * shifted_e - forward_year
            for y in catalog_years:
                if abs(y - t_mirror) <= tolerance_years:
                    t_hits += 1
        sum_null += t_hits
        sum_sq_null += t_hits * t_hits
        if t_hits >= observed_hits:
            ge_observed += 1

    mean_null = sum_null / max(1, trials)
    variance = max(0.0, sum_sq_null / max(1, trials) - mean_null * mean_null)
    sd_null = math.sqrt(variance)
    empirical_p = (ge_observed + 1) / (trials + 1)
    z_score = (observed_hits - mean_null) / sd_null if sd_null > 1e-9 else 0.0

    return {
        "schemaVersion": "oliv.phase3b2.epicenter_permutation_audit.v1",
        "forwardYear": forward_year,
        "catalogNodeCount": len(catalog_years),
        "epicenterCount": len(epicenter_years),
        "toleranceYears": tolerance_years,
        "trials": trials,
        "seed": seed,
        "observedHits": observed_hits,
        "meanNullHits": round(mean_null, 4),
        "sdNullHits": round(sd_null, 4),
        "empiricalPValue": round(empirical_p, 5),
        "zScore": round(z_score, 3),
        "mirrors": mirrors,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="O.L.I.V. Phase 3B.2 T'=2E-T Shifted-Epicenter Permutation Audit"
    )
    parser.add_argument(
        "--catalog",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parents[1]
        / "archives"
        / "h3_reference_catalogs.json",
    )
    parser.add_argument("--year", type=float, default=2040.0)
    parser.add_argument("--tolerance", type=float, default=2.0)
    parser.add_argument("--trials", type=int, default=1000)
    parser.add_argument("--seed", type=int, default=2046)
    args = parser.parse_args()

    years = load_catalog_years(args.catalog)
    result = run_shifted_epicenter_permutation_audit(
        args.year,
        years,
        tolerance_years=args.tolerance,
        trials=args.trials,
        seed=args.seed,
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
