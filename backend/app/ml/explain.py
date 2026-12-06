"""Exact Shapley-value explanations for a 3-feature model.

With only three inputs we can enumerate all 2^3 feature coalitions, so the
values are exact interventional SHAP values (same definition as
shap.KernelExplainer / shap.Explainer with a background set) - no sampling noise.
Values are in probability units and sum to (prediction - baseline).
"""
from __future__ import annotations

from itertools import combinations
from math import factorial

import pandas as pd

from .features import FEATURES


def shapley_values(pipeline, x: dict, background: pd.DataFrame) -> tuple[dict[str, float], float, float]:
    n = len(FEATURES)
    # Build every coalition's frame and score them in ONE predict_proba call (fast).
    coalitions = [frozenset(c) for k in range(n + 1) for c in combinations(FEATURES, k)]
    frames = []
    for coal in coalitions:
        frame = background[FEATURES].copy()
        for f in coal:
            frame[f] = x[f]
        frames.append(frame)
    probs = pipeline.predict_proba(pd.concat(frames, ignore_index=True))[:, 1].reshape(len(coalitions), -1).mean(axis=1)
    cache = dict(zip(coalitions, probs.tolist()))

    def value(coalition: frozenset) -> float:
        return cache[coalition]

    phi = {}
    for f in FEATURES:
        others = [g for g in FEATURES if g != f]
        total = 0.0
        for k in range(len(others) + 1):
            w = factorial(k) * factorial(n - k - 1) / factorial(n)
            for subset in combinations(others, k):
                s = frozenset(subset)
                total += w * (value(s | {f}) - value(s))
        phi[f] = total
    baseline = value(frozenset())
    full = value(frozenset(FEATURES))
    return phi, baseline, full


def background_sample(train_df: pd.DataFrame, n: int = 200, seed: int = 42) -> pd.DataFrame:
    return train_df[FEATURES].sample(n=min(n, len(train_df)), random_state=seed).reset_index(drop=True)

