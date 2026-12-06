"""Export the trained model + data so the frontend can run fully in the browser (no server).

Run:  python -m app.ml.export_web   (from backend/)
Writes frontend/public/data/{model.json, sessions.json, meta.json}.

model.json holds the calibrated Random Forest as plain arrays. The browser re-implements
exactly the same preprocessing (log1p, one-hot) and tree traversal, and the tests below
check that it reproduces scikit-learn's probabilities.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from ..store import ModelStore
from .features import FEATURES, VISITOR_TYPES

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "frontend" / "public" / "data"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    s = ModelStore()
    cal = s.model.calibrated_classifiers_[0]
    pipe = cal.estimator.estimator
    rf = pipe.named_steps["model"]
    trees = []
    for est in rf.estimators_:
        t = est.tree_
        leaf_p = t.value[:, 0, 1] / t.value[:, 0, :].sum(axis=1)
        trees.append({
            "f": t.feature.tolist(), "t": [float(x) for x in t.threshold],
            "l": t.children_left.tolist(), "r": t.children_right.tolist(),
            "p": [round(float(x), 8) for x in leaf_p],
        })
    model = {
        "name": s.meta["model_name"], "visitor_types": VISITOR_TYPES,
        "inputs": "[log1p(product_pages), log1p(product_time_sec), onehot(New, Returning, Other)]",
        "sigmoid": {"a": float(cal.calibrators[0].a_), "b": float(cal.calibrators[0].b_)},
        "trees": trees,
        "background": s.background[FEATURES].to_dict("list"),
    }
    (OUT / "model.json").write_text(json.dumps(model, separators=(",", ":")))

    d = s.sessions
    split_code = {"train": 0, "validation": 1, "test": 2}
    cols = {
        "split": d["split"].map(split_code).tolist(),
        "pages": d["product_pages"].astype(int).tolist(),
        "time": d["product_time_sec"].round(1).tolist(),
        "visitor": d["visitor_type"].map({v: i for i, v in enumerate(VISITOR_TYPES)}).tolist(),
        "y": d["purchased"].astype(int).tolist(),
        "p": d["probability"].round(6).tolist(),
        "month": d["Month"].tolist(),
        "weekend": d["Weekend"].astype(str).str.upper().eq("TRUE").astype(int).tolist(),
        "admin": d["Administrative"].astype(int).tolist(),
        "info": d["Informational"].astype(int).tolist(),
        "bounce": d["BounceRates"].round(5).tolist(),
        "exit": d["ExitRates"].round(5).tolist(),
        "pv": d["PageValues"].round(3).tolist(),
    }
    (OUT / "sessions.json").write_text(json.dumps(cols, separators=(",", ":")))
    (OUT / "meta.json").write_text(json.dumps(s.meta, separators=(",", ":")))

    # Reference predictions for the JS parity check.
    probe = d.sample(300, random_state=1)
    ref = {"rows": probe[FEATURES].to_dict("records"),
           "p": s.model.predict_proba(probe[FEATURES])[:, 1].tolist()}
    (ROOT / "frontend" / "e2e" / "parity_reference.json").write_text(json.dumps(ref))
    sizes = {f.name: f"{f.stat().st_size / 1e6:.2f} MB" for f in OUT.iterdir()}
    print("wrote", sizes, "nodes", sum(len(t["f"]) for t in trees), "max |stored-p - model|",
          float(np.abs(d["probability"] - s.model.predict_proba(d[FEATURES])[:, 1]).max()))


if __name__ == "__main__":
    main()
