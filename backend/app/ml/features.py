"""Single source of truth for model features and preprocessing.

Training and the API both import from here, so serving uses exactly the
same preprocessing as training (no train/serve skew).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

# Raw dataset columns -> API names
NUMERIC_FEATURES = ["product_pages", "product_time_sec"]
CATEGORICAL_FEATURES = ["visitor_type"]
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
TARGET = "purchased"

VISITOR_TYPES = ["New_Visitor", "Returning_Visitor", "Other"]
VISITOR_LABELS = {"New_Visitor": "New Visitor", "Returning_Visitor": "Returning Visitor", "Other": "Other"}

RAW_TO_API = {
    "ProductRelated": "product_pages",
    "ProductRelated_Duration": "product_time_sec",
    "VisitorType": "visitor_type",
    "Revenue": "purchased",
}

# Validation limits (also enforced by Pydantic). Upper bounds are a little above
# the dataset maximum (705 pages, ~63,974 s) so realistic sessions are accepted.
LIMITS = {
    "product_pages": (0, 1000),
    "product_time_sec": (0.0, 86_400.0),  # one day
}

# Columns that exist in the UCI data but are NOT used, with the reason.
EXCLUDED = {
    "PageValues": "Leakage risk: Google Analytics 'Page Value' is computed from completed e-commerce "
    "transactions, so a session that buys gives its pages value. It partly encodes the outcome.",
    "Revenue": "This is the target (purchase outcome) itself.",
    "ExitRates / BounceRates": "Page-level aggregates computed by Google Analytics over all visits, "
    "including future ones; not reliably known for a live session. Outside the small input set.",
    "Administrative / Informational (+ durations)": "Available at session end, but outside the small "
    "input set chosen for this app (product engagement + visitor type).",
    "Month / SpecialDay / Weekend / OS / Browser / Region / TrafficType": "Context fields kept for "
    "dashboard analysis only; not model inputs to keep the model small and explainable.",
}


def load_raw(path: str) -> pd.DataFrame:
    df = pd.read_csv(path)
    missing = [c for c in RAW_TO_API if c not in df.columns]
    if missing:
        raise ValueError(f"Dataset is missing columns: {missing}")
    return df


def to_model_frame(raw: pd.DataFrame) -> pd.DataFrame:
    """Clean the raw UCI frame into model inputs + target."""
    df = raw.rename(columns=RAW_TO_API).copy()
    df["product_pages"] = pd.to_numeric(df["product_pages"], errors="coerce")
    df["product_time_sec"] = pd.to_numeric(df["product_time_sec"], errors="coerce")
    # Missing numeric values are imputed with 0 (= no activity recorded). The UCI file has none.
    df["product_pages"] = df["product_pages"].fillna(0).clip(lower=0)
    df["product_time_sec"] = df["product_time_sec"].fillna(0).clip(lower=0)
    df["visitor_type"] = df["visitor_type"].where(df["visitor_type"].isin(VISITOR_TYPES), "Other")
    df[TARGET] = df[TARGET].astype(str).str.upper().eq("TRUE").astype(int)
    return df


def build_preprocessor(scale: bool) -> ColumnTransformer:
    # Page counts and durations are heavily right-skewed -> log1p.
    num_steps = [("log1p", FunctionTransformer(np.log1p, feature_names_out="one-to-one"))]
    if scale:
        num_steps.append(("scale", StandardScaler()))
    return ColumnTransformer(
        [
            ("num", Pipeline(num_steps), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(categories=[VISITOR_TYPES], handle_unknown="ignore"), CATEGORICAL_FEATURES),
        ]
    )


def make_pipeline(estimator, scale: bool) -> Pipeline:
    return Pipeline([("prep", build_preprocessor(scale)), ("model", estimator)])
