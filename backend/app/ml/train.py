"""Train, compare and select the purchase-likelihood classifier.

Run:  python -m app.ml.train   (from the backend/ directory)

Protocol (seed 42, stratified on the purchase label):
  * 60% train  - fit candidate models
  * 20% validation - compare models (average precision), calibrate probabilities (sigmoid) and
                     choose the decision threshold (max F1)
  * 20% test   - held out; touched once for the final reported metrics and misclassified examples
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.frozen import FrozenEstimator
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier

from .features import EXCLUDED, FEATURES, TARGET, load_raw, make_pipeline, to_model_frame

SEED = 42
ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "online_shoppers_intention.csv"
ART = ROOT / "artifacts"


def candidates():
    return {
        "Logistic Regression": make_pipeline(
            LogisticRegression(class_weight="balanced", max_iter=1000, random_state=SEED), scale=True
        ),
        "Decision Tree": make_pipeline(
            DecisionTreeClassifier(max_depth=5, min_samples_leaf=50, class_weight="balanced", random_state=SEED),
            scale=False,
        ),
        "Random Forest": make_pipeline(
            RandomForestClassifier(
                n_estimators=300, max_depth=8, min_samples_leaf=20, class_weight="balanced",
                random_state=SEED, n_jobs=-1,
            ),
            scale=False,
        ),
    }


def metrics_at(y, p, thr) -> dict:
    pred = (p >= thr).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {
        "threshold": float(thr),
        "precision": float(precision_score(y, pred, zero_division=0)),
        "recall": float(recall_score(y, pred, zero_division=0)),
        "f1": float(f1_score(y, pred, zero_division=0)),
        "accuracy": float(accuracy_score(y, pred)),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }


def reliability(y, p, bins=(0, .1, .2, .3, .4, .5, .7, 1.01)) -> list[dict]:
    out = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (p >= lo) & (p < hi)
        if m.sum():
            out.append({"bin": f"{lo:.0%}-{min(hi, 1):.0%}", "sessions": int(m.sum()),
                        "mean_predicted": float(p[m].mean()), "observed_rate": float(y[m].mean())})
    return out


def best_f1_threshold(y, p) -> float:
    prec, rec, thr = precision_recall_curve(y, p)
    f1 = 2 * prec[:-1] * rec[:-1] / np.clip(prec[:-1] + rec[:-1], 1e-12, None)
    return float(thr[int(np.argmax(f1))])


def main() -> dict:
    ART.mkdir(exist_ok=True)
    raw = load_raw(str(DATA))
    df = to_model_frame(raw)
    df.insert(0, "session_id", [f"S{i + 1:05d}" for i in range(len(df))])  # row number in the UCI file

    idx_train, idx_tmp = train_test_split(df.index, test_size=0.4, stratify=df[TARGET], random_state=SEED)
    idx_val, idx_test = train_test_split(idx_tmp, test_size=0.5, stratify=df.loc[idx_tmp, TARGET], random_state=SEED)
    split = pd.Series("train", index=df.index)
    split[idx_val] = "validation"
    split[idx_test] = "test"
    df["split"] = split

    tr, va, te = df.loc[idx_train], df.loc[idx_val], df.loc[idx_test]

    comparison, fitted = [], {}
    for name, pipe in candidates().items():
        pipe.fit(tr[FEATURES], tr[TARGET])
        pv = pipe.predict_proba(va[FEATURES])[:, 1]
        thr = best_f1_threshold(va[TARGET], pv)
        comparison.append({
            "model": name,
            "val_average_precision": float(average_precision_score(va[TARGET], pv)),
            "val_roc_auc": float(roc_auc_score(va[TARGET], pv)),
            "val_best_f1_threshold": thr,
            **{f"val_{k}": v for k, v in metrics_at(va[TARGET], pv, thr).items() if k != "confusion_matrix"},
        })
        fitted[name] = pipe
        print(f"{name:20s} val AP={comparison[-1]['val_average_precision']:.3f} "
              f"AUC={comparison[-1]['val_roc_auc']:.3f} F1={comparison[-1]['val_f1']:.3f}")

    best = max(comparison, key=lambda r: r["val_average_precision"])
    name = best["model"]
    # class_weight='balanced' inflates raw scores (mean ~0.4 vs a 15% base rate). Calibrate on the
    # validation split so a displayed "30%" means roughly 30 of 100 similar sessions purchased.
    model = CalibratedClassifierCV(FrozenEstimator(fitted[name]), method="sigmoid")
    model.fit(va[FEATURES], va[TARGET])
    pv_cal = model.predict_proba(va[FEATURES])[:, 1]
    threshold = best_f1_threshold(va[TARGET], pv_cal)
    print(f"Selected: {name}, calibrated; threshold {threshold:.3f} from validation; "
          f"mean val prob {pv_cal.mean():.3f} vs rate {va[TARGET].mean():.3f}")

    # Final, one-time evaluation on the held-out test split.
    pt = model.predict_proba(te[FEATURES])[:, 1]
    test_metrics = metrics_at(te[TARGET], pt, threshold)
    test_metrics["average_precision"] = float(average_precision_score(te[TARGET], pt))
    test_metrics["roc_auc"] = float(roc_auc_score(te[TARGET], pt))
    print("Test:", {k: round(v, 3) for k, v in test_metrics.items() if isinstance(v, float)})

    imp = permutation_importance(model, te[FEATURES], te[TARGET], scoring="average_precision",
                                 n_repeats=10, random_state=SEED)
    importance = [{"feature": f, "importance": float(m), "std": float(s)}
                  for f, m, s in zip(FEATURES, imp.importances_mean, imp.importances_std)]

    # Scores for every session (used by the explorer); evaluation uses test rows only.
    df["probability"] = model.predict_proba(df[FEATURES])[:, 1]
    keep = ["session_id", "split", *FEATURES, TARGET, "probability",
            "Month", "Weekend", "Administrative", "Informational", "BounceRates", "ExitRates", "PageValues"]
    out = pd.concat([df[["session_id", "split", *FEATURES, TARGET, "probability"]],
                     raw[["Month", "Weekend", "Administrative", "Informational", "BounceRates", "ExitRates", "PageValues"]]],
                    axis=1)[keep]
    out.to_csv(ART / "sessions_scored.csv", index=False)

    joblib.dump(model, ART / "model.joblib")
    meta = {
        "model_name": name,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "random_seed": SEED,
        "dataset": "UCI Online Shoppers Purchasing Intention (Sakar et al., 2018), 12,330 sessions",
        "features": FEATURES,
        "excluded_features": EXCLUDED,
        "scoring_point": "End of the browsing session, before the purchase outcome is recorded.",
        "split": {"train": len(tr), "validation": len(va), "test": len(te),
                  "method": "Stratified 60/20/20 split on the purchase label, seed 42"},
        "class_balance": {"train_purchase_rate": float(tr[TARGET].mean()),
                          "test_purchase_rate": float(te[TARGET].mean())},
        "imbalance_handling": "class_weight='balanced' on all candidate models; probabilities then "
                              "calibrated (Platt/sigmoid) on the validation split",
        "calibration": {"method": "sigmoid", "fitted_on": "validation",
                        "test_mean_probability": float(pt.mean()), "test_purchase_rate": float(te[TARGET].mean()),
                        "reliability": reliability(te[TARGET].values, pt)},
        "default_threshold": threshold,
        "threshold_method": "Threshold that maximises F1 for purchases on the validation split",
        "model_comparison": comparison,
        "selection_metric": "Validation average precision (area under precision-recall curve)",
        "test_metrics": test_metrics,
        "permutation_importance": importance,
    }
    (ART / "metadata.json").write_text(json.dumps(meta, indent=2))
    return meta


if __name__ == "__main__":
    main()
