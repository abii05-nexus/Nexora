"""Nexora - FastAPI backend.

Run: uvicorn app.main:app --reload --port 8000   (from backend/)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import io
import json
import uuid
from typing import Literal, Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from . import reports
from .ml.explain import shapley_values
from .ml.features import FEATURES, LIMITS, TARGET, VISITOR_LABELS, VISITOR_TYPES
from .ml.train import metrics_at
from .store import DB, UPLOAD_DIR, ModelStore, now

app = FastAPI(
    title="Nexora API",
    version="1.0.0",
    description="Purchase-likelihood scoring for online store browsing sessions "
    "(UCI Online Shoppers Purchasing Intention dataset).",
)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

store = ModelStore()
db = DB()
UPLOAD_DIR.mkdir(exist_ok=True)
if not db.q("SELECT id FROM notifications LIMIT 1"):
    db.notify("model", "Model loaded", f"{store.meta['model_name']} trained on "
              f"{store.meta['split']['train']:,} sessions is ready.")

MONTH_ORDER = ["Feb", "Mar", "May", "June", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
FEATURE_LABELS = {"product_pages": "Product pages viewed", "product_time_sec": "Time on product pages",
                  "visitor_type": "Visitor type"}


# ----------------------------------------------------------------------------- schemas
class SessionInput(BaseModel):
    product_pages: int = Field(..., ge=LIMITS["product_pages"][0], le=LIMITS["product_pages"][1],
                               description="Number of product pages viewed in the session")
    product_time_sec: float = Field(..., ge=LIMITS["product_time_sec"][0], le=LIMITS["product_time_sec"][1],
                                    description="Total seconds spent on product pages")
    visitor_type: Literal["New_Visitor", "Returning_Visitor", "Other"]

    @field_validator("product_time_sec")
    @classmethod
    def time_consistent(cls, v, info):
        pages = info.data.get("product_pages")
        if pages == 0 and v > 0:
            raise ValueError("Time on product pages must be 0 when no product pages were viewed")
        return v


class PredictRequest(SessionInput):
    save_to_history: bool = True
    source: Literal["custom", "sample", "what-if", "session"] = "custom"
    session_id: Optional[str] = Field(None, max_length=20)
    note: Optional[str] = Field(None, max_length=200)


class SettingsBody(BaseModel):
    threshold: float = Field(..., gt=0.0, lt=1.0)


# ----------------------------------------------------------------------------- helpers
def threshold() -> float:
    return float(db.get_setting("threshold", store.meta["default_threshold"]))


def fmt_session(r: dict, thr: float) -> dict:
    prob = float(r["probability"])
    pred = int(prob >= thr)
    actual = int(r[TARGET])
    err = None if pred == actual else ("false_positive" if pred == 1 else "false_negative")
    return {
        "session_id": r["session_id"], "split": r["split"],
        "product_pages": int(r["product_pages"]), "product_time_sec": round(float(r["product_time_sec"]), 1),
        "visitor_type": r["visitor_type"], "actual": actual, "probability": round(prob, 4),
        "predicted": pred, "error_type": err, "month": r["Month"], "weekend": bool(r["Weekend"]),
    }


def explain(x: dict, prob: float) -> dict:
    phi, base, full = shapley_values(store.model, x, store.background)
    contribs = sorted(
        [{"feature": f, "label": FEATURE_LABELS[f], "value": x[f], "contribution": round(v, 4),
          "direction": "raises" if v > 0 else "lowers"} for f, v in phi.items()],
        key=lambda c: -abs(c["contribution"]))
    top = contribs[0]
    summary = (f"Compared with a typical training session (average score {base:.0%}), "
               f"{top['label'].lower()} {top['direction']} this estimate the most "
               f"({top['contribution']:+.1%}).")
    return {"method": "Exact Shapley values (3 features, 200-session training background)",
            "baseline": round(base, 4), "contributions": contribs, "summary": summary}


def band(prob: float) -> str:
    """Bands relative to the ~15.5% base purchase rate (probabilities are calibrated)."""
    if prob < 0.08:
        return "Low"
    if prob < 0.18:
        return "Around average"
    if prob < 0.30:
        return "Above average"
    return "High"


def score(x: dict) -> float:
    return float(store.model.predict_proba(pd.DataFrame([x])[FEATURES])[0, 1])


def misclassified_frame(thr: float) -> pd.DataFrame:
    t = store.test.copy()
    t["predicted"] = (t["probability"] >= thr).astype(int)
    t = t[t["predicted"] != t[TARGET]].copy()
    t["error_type"] = np.where(t["predicted"] == 1, "false_positive", "false_negative")
    return t


def test_precision(thr: float) -> float:
    t = store.test
    flagged = t["probability"] >= thr
    return float(t.loc[flagged, TARGET].mean()) if flagged.any() else 0.0


def metrics_payload(thr: float) -> dict:
    t = store.test
    m = metrics_at(t[TARGET].values, t["probability"].values, thr)
    m["average_precision"] = store.meta["test_metrics"]["average_precision"]
    m["roc_auc"] = store.meta["test_metrics"]["roc_auc"]
    curve = []
    for c in np.round(np.arange(0.05, 0.96, 0.05), 2):
        cm = metrics_at(t[TARGET].values, t["probability"].values, float(c))
        curve.append({"threshold": float(c), "precision": cm["precision"], "recall": cm["recall"], "f1": cm["f1"]})
    return {
        "model_name": store.meta["model_name"], "threshold": thr,
        "default_threshold": store.meta["default_threshold"], "metrics": m, "threshold_curve": curve,
        "train_sessions": store.meta["split"]["train"], "validation_sessions": store.meta["split"]["validation"],
        "test_sessions": store.meta["split"]["test"], "test_purchase_rate": store.meta["class_balance"]["test_purchase_rate"],
        "model_comparison": store.meta["model_comparison"], "selection_metric": store.meta["selection_metric"],
        "evaluated_on": "Held-out test split (never used for training, model selection or threshold choice)",
    }


# ----------------------------------------------------------------------------- core endpoints
@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok", "model_loaded": store.model is not None, "model_name": store.meta["model_name"],
            "time": now()}


@app.get("/api/model/info", tags=["model"])
def model_info():
    m = store.meta
    return {**{k: m[k] for k in ["model_name", "trained_at", "random_seed", "dataset", "features",
                                   "excluded_features", "scoring_point", "split", "class_balance",
                                   "imbalance_handling", "calibration", "default_threshold", "threshold_method",
                                   "selection_metric", "model_comparison", "permutation_importance"]},
            "active_threshold": threshold()}


@app.get("/api/model/metrics", tags=["model"])
def model_metrics(threshold_override: Optional[float] = Query(None, alias="threshold", gt=0, lt=1)):
    return metrics_payload(threshold_override if threshold_override is not None else threshold())


@app.get("/api/model/misclassified", tags=["model"])
def misclassified(
    error_type: Optional[Literal["false_positive", "false_negative"]] = None,
    visitor_type: Optional[Literal["New_Visitor", "Returning_Visitor", "Other"]] = None,
    search: Optional[str] = Query(None, max_length=20),
    sort: Literal["probability", "product_pages", "product_time_sec", "session_id"] = "probability",
    order: Literal["asc", "desc"] = "desc",
    limit: int = Query(25, ge=1, le=500), offset: int = Query(0, ge=0),
):
    thr = threshold()
    t = misclassified_frame(thr)
    counts = {"false_positive": int((t["error_type"] == "false_positive").sum()),
              "false_negative": int((t["error_type"] == "false_negative").sum())}
    if error_type:
        t = t[t["error_type"] == error_type]
    if visitor_type:
        t = t[t["visitor_type"] == visitor_type]
    if search:
        t = t[t["session_id"].str.contains(search.strip(), case=False, regex=False)]
    t = t.sort_values(sort, ascending=order == "asc")
    items = [fmt_session(r, thr) for r in t.iloc[offset:offset + limit].to_dict("records")]
    return {"threshold": thr, "total": len(t), "counts": counts, "items": items}


@app.get("/api/sessions", tags=["sessions"])
def list_sessions(
    split: Literal["test", "train", "validation", "all"] = "test",
    outcome: Optional[Literal["purchase", "no_purchase"]] = None,
    visitor_type: Optional[Literal["New_Visitor", "Returning_Visitor", "Other"]] = None,
    search: Optional[str] = Query(None, max_length=20),
    sort: Literal["probability", "product_pages", "product_time_sec", "session_id"] = "session_id",
    order: Literal["asc", "desc"] = "asc",
    limit: int = Query(25, ge=1, le=500), offset: int = Query(0, ge=0),
):
    s = store.sessions if split == "all" else store.sessions[store.sessions["split"] == split]
    if outcome:
        s = s[s[TARGET] == (1 if outcome == "purchase" else 0)]
    if visitor_type:
        s = s[s["visitor_type"] == visitor_type]
    if search:
        s = s[s["session_id"].str.contains(search.strip(), case=False, regex=False)]
    s = s.sort_values(sort, ascending=order == "asc")
    thr = threshold()
    return {"total": len(s), "threshold": thr,
            "items": [fmt_session(r, thr) for r in s.iloc[offset:offset + limit].to_dict("records")]}


@app.get("/api/sessions/samples", tags=["sessions"])
def samples():
    """Curated sample sessions, all drawn from the held-out test split."""
    t, thr = store.test, threshold()
    hi = t["product_pages"].quantile(0.9)
    lo = t["product_pages"].quantile(0.25)
    rules = [
        ("High engagement - purchased", "high_engagement", (t.product_pages >= hi) & (t[TARGET] == 1)),
        ("High engagement - no purchase", "high_engagement", (t.product_pages >= hi) & (t[TARGET] == 0)),
        ("Low engagement - no purchase", "low_engagement", (t.product_pages <= lo) & (t[TARGET] == 0)),
        ("Low engagement - purchased", "low_engagement", (t.product_pages <= lo) & (t[TARGET] == 1)),
        ("New visitor - purchased", "new_visitor", (t.visitor_type == "New_Visitor") & (t[TARGET] == 1)),
        ("New visitor - no purchase", "new_visitor", (t.visitor_type == "New_Visitor") & (t[TARGET] == 0)),
        ("Returning visitor - purchased", "returning_visitor", (t.visitor_type == "Returning_Visitor") & (t[TARGET] == 1)),
        ("Returning visitor - no purchase", "returning_visitor", (t.visitor_type == "Returning_Visitor") & (t[TARGET] == 0)),
        ("Typical session - purchased", "purchase", (t.product_pages.between(15, 50)) & (t[TARGET] == 1)),
        ("Typical session - no purchase", "no_purchase", (t.product_pages.between(15, 50)) & (t[TARGET] == 0)),
    ]
    out = []
    for i, (title, cat, mask) in enumerate(rules):
        pool = t[mask]
        if len(pool):
            r = pool.sample(1, random_state=7 + i).iloc[0].to_dict()
            out.append({"title": title, "category": cat, **fmt_session(r, thr)})
    return {"threshold": thr, "items": out}


@app.get("/api/sessions/{session_id}", tags=["sessions"])
def get_session(session_id: str):
    s = store.sessions[store.sessions["session_id"] == session_id.upper()]
    if s.empty:
        raise HTTPException(404, f"Session '{session_id}' not found. IDs look like S00042.")
    r = s.iloc[0].to_dict()
    out = fmt_session(r, threshold())
    out["context"] = {k: (float(r[k]) if isinstance(r[k], (int, float, np.floating, np.integer)) else r[k])
                      for k in ["Administrative", "Informational", "BounceRates", "ExitRates", "PageValues"]}
    out["explanation"] = explain({f: r[f] for f in FEATURES}, float(r["probability"]))
    out["note"] = ("Held-out test session: the prediction is a genuine out-of-sample estimate."
                   if r["split"] == "test" else
                   f"This session was in the {r['split']} split; its score is not an independent evaluation.")
    return out


@app.post("/api/predict", tags=["prediction"])
def predict(body: PredictRequest):
    x = {"product_pages": body.product_pages, "product_time_sec": body.product_time_sec,
         "visitor_type": body.visitor_type}
    prob, thr = score(x), threshold()
    pred = int(prob >= thr)
    history_id = None
    if body.save_to_history:
        history_id = db.x(
            "INSERT INTO history(created_at,source,session_id,product_pages,product_time_sec,visitor_type,"
            "probability,threshold,predicted,note) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (now(), body.source, body.session_id, body.product_pages, body.product_time_sec, body.visitor_type,
             prob, thr, pred, body.note))
    return {
        "input": x, "probability": round(prob, 4), "threshold": thr, "predicted_class": pred,
        "label": "Predicted purchase" if pred else "Predicted no purchase", "likelihood_band": band(prob),
        "explanation": explain(x, prob), "base_rate": store.meta["class_balance"]["train_purchase_rate"],
        "history_id": history_id, "model_name": store.meta["model_name"],
        "caveat": "This is a model estimate from three browsing signals, not a certainty. "
                  f"At this threshold the model is right about {test_precision(thr):.0%} "
                  "of the time when it predicts a purchase (held-out test data).",
    }


# ----------------------------------------------------------------------------- history & settings
@app.get("/api/history", tags=["history"])
def history(limit: int = Query(100, ge=1, le=1000)):
    return {"items": db.q("SELECT * FROM history ORDER BY id DESC LIMIT ?", (limit,))}


@app.delete("/api/history", tags=["history"])
def clear_history():
    db.x("DELETE FROM history")
    db.notify("history", "Prediction history cleared")
    return {"status": "cleared"}


@app.delete("/api/history/{item_id}", tags=["history"])
def delete_history(item_id: int):
    if not db.q("SELECT id FROM history WHERE id=?", (item_id,)):
        raise HTTPException(404, "History item not found")
    db.x("DELETE FROM history WHERE id=?", (item_id,))
    return {"status": "deleted"}


@app.get("/api/settings", tags=["settings"])
def get_settings():
    return {"threshold": threshold(), "default_threshold": store.meta["default_threshold"]}


@app.put("/api/settings", tags=["settings"])
def put_settings(body: SettingsBody):
    db.set_setting("threshold", body.threshold)
    db.notify("settings", "Decision threshold changed", f"Now {body.threshold:.0%}")
    return get_settings()


@app.post("/api/settings/reset", tags=["settings"])
def reset_settings():
    db.x("DELETE FROM settings WHERE key='threshold'")
    return get_settings()


@app.get("/api/notifications", tags=["system"])
def notifications():
    items = db.q("SELECT * FROM notifications ORDER BY id DESC LIMIT 20")
    return {"items": items, "unread": sum(1 for i in items if not i["read"])}


@app.post("/api/notifications/read", tags=["system"])
def read_notifications():
    db.x("UPDATE notifications SET read=1")
    return {"status": "ok"}


# ----------------------------------------------------------------------------- dashboard
@app.get("/api/dashboard/summary", tags=["dashboard"])
def dashboard(months: Optional[str] = Query(None, description="Comma-separated months, e.g. Nov,Dec")):
    s = store.sessions
    if months:
        wanted = [m.strip() for m in months.split(",") if m.strip()]
        bad = [m for m in wanted if m not in MONTH_ORDER]
        if bad:
            raise HTTPException(422, f"Unknown month(s): {bad}. Valid: {MONTH_ORDER}")
        s = s[s["Month"].isin(wanted)]
    if s.empty:
        raise HTTPException(404, "No sessions match this filter")
    n, buys = len(s), int(s[TARGET].sum())
    by_month = []
    for m in MONTH_ORDER:
        g = s[s["Month"] == m]
        if len(g):
            by_month.append({"month": m, "sessions": len(g), "purchases": int(g[TARGET].sum()),
                             "conversion_rate": float(g[TARGET].mean())})
    visitors = []
    for v in VISITOR_TYPES:
        g = s[s["visitor_type"] == v]
        if len(g):
            visitors.append({"visitor_type": VISITOR_LABELS[v], "sessions": len(g), "purchases": int(g[TARGET].sum()),
                             "conversion_rate": float(g[TARGET].mean()),
                             "avg_pages": float(g["product_pages"].mean()),
                             "avg_minutes": float(g["product_time_sec"].mean() / 60)})
    edges = [0, 1, 6, 11, 21, 41, 81, 161, 10_000]
    labels = ["0", "1-5", "6-10", "11-20", "21-40", "41-80", "81-160", "161+"]
    cut = pd.cut(s["product_pages"], bins=edges, right=False, labels=labels)
    engagement = []
    for lab in labels:
        g = s[cut == lab]
        engagement.append({"bucket": lab, "sessions": len(g), "purchases": int(g[TARGET].sum()),
                           "conversion_rate": float(g[TARGET].mean()) if len(g) else 0.0})
    tedges = [0, 60, 300, 600, 1200, 2400, 4800, 1e9]
    tlabels = ["<1 min", "1-5 min", "5-10 min", "10-20 min", "20-40 min", "40-80 min", "80+ min"]
    tcut = pd.cut(s["product_time_sec"], bins=tedges, right=False, labels=tlabels)
    time_dist = [{"bucket": lab, "sessions": int((tcut == lab).sum()),
                  "conversion_rate": float(s[tcut == lab][TARGET].mean()) if (tcut == lab).any() else 0.0}
                 for lab in tlabels]
    return {
        "filter": {"months": months.split(",") if months else MONTH_ORDER, "available_months": MONTH_ORDER},
        "kpis": {"total_sessions": n, "purchase_sessions": buys, "non_purchase_sessions": n - buys,
                 "conversion_rate": buys / n, "avg_product_pages": float(s["product_pages"].mean()),
                 "avg_product_minutes": float(s["product_time_sec"].mean() / 60),
                 "median_product_minutes": float(s["product_time_sec"].median() / 60)},
        "distribution": [{"name": "Purchase", "value": buys}, {"name": "No purchase", "value": n - buys}],
        "by_month": by_month, "visitors": visitors, "engagement": engagement, "time_distribution": time_dist,
        "feature_importance": [{**i, "label": FEATURE_LABELS[i["feature"]]} for i in store.meta["permutation_importance"]],
        "note": "Dataset covers one year of sessions; only the month is recorded (no day or year), "
                "and January/April are absent from the source data.",
    }


# ----------------------------------------------------------------------------- dataset management
DATA_DICTIONARY = [
    {"feature": "product_pages", "source_column": "ProductRelated", "label": "Product pages viewed",
     "meaning": "Number of product-related pages the visitor opened during the session.",
     "available_when": "Accumulates during the session; final value known at session end.",
     "available_at_scoring": True,
     "leakage_risk": "Low. Counts browsing before checkout; it does not record whether payment happened."},
    {"feature": "product_time_sec", "source_column": "ProductRelated_Duration", "label": "Time on product pages",
     "meaning": "Total seconds spent on product-related pages in the session.",
     "available_when": "Accumulates during the session; final value known at session end.",
     "available_at_scoring": True,
     "leakage_risk": "Low. Measures browsing time on product pages only, not checkout pages."},
    {"feature": "visitor_type", "source_column": "VisitorType", "label": "Visitor type",
     "meaning": "Whether the visitor is new, returning, or other (unclassified) according to analytics cookies.",
     "available_when": "Known at the start of the session.", "available_at_scoring": True,
     "leakage_risk": "None. Determined before any purchase decision."},
    {"feature": "purchased (target)", "source_column": "Revenue", "label": "Purchase outcome",
     "meaning": "Whether the session ended with a transaction. This is what the model predicts.",
     "available_when": "Only after the session ends with or without a transaction.", "available_at_scoring": False,
     "leakage_risk": "This IS the outcome - never used as an input."},
]

COLUMN_ALIASES = {
    "product_pages": ["product_pages", "productrelated", "product pages", "pages", "product_pages_viewed"],
    "product_time_sec": ["product_time_sec", "productrelated_duration", "product_duration", "time_on_product_pages",
                         "duration", "product time"],
    "visitor_type": ["visitor_type", "visitortype", "visitor type", "visitor"],
    "purchased": ["purchased", "revenue", "purchase", "converted", "outcome"],
}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_ROWS = 50_000


def _read_csv(content: bytes) -> pd.DataFrame:
    if not content:
        raise HTTPException(400, "The file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is larger than 5 MB.")
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as e:  # noqa: BLE001 - surface parser message to the analyst
        raise HTTPException(400, f"Could not read the file as CSV: {str(e)[:200]}")
    if df.empty or len(df.columns) == 0:
        raise HTTPException(400, "The CSV has no data rows.")
    if len(df) > MAX_ROWS:
        raise HTTPException(413, f"Too many rows ({len(df):,}). Maximum is {MAX_ROWS:,}.")
    return df


def _suggest_mapping(cols: list[str]) -> dict:
    norm = {c.strip().lower(): c for c in cols}
    out = {}
    for target, aliases in COLUMN_ALIASES.items():
        out[target] = next((norm[a] for a in aliases if a in norm), None)
    return out


VISITOR_NORMALISE = {"new_visitor": "New_Visitor", "new visitor": "New_Visitor", "new": "New_Visitor",
                     "returning_visitor": "Returning_Visitor", "returning visitor": "Returning_Visitor",
                     "returning": "Returning_Visitor", "other": "Other"}


def _validate(df: pd.DataFrame, mapping: dict) -> tuple[dict, pd.DataFrame]:
    errors, warnings = [], []
    for req in ["product_pages", "product_time_sec", "visitor_type"]:
        col = mapping.get(req)
        if not col:
            errors.append(f"No column mapped to required field '{req}'.")
        elif col not in df.columns:
            errors.append(f"Mapped column '{col}' for '{req}' is not in the file.")
    if errors:
        return {"status": "invalid", "errors": errors, "warnings": warnings}, pd.DataFrame()
    out = pd.DataFrame({
        "product_pages": pd.to_numeric(df[mapping["product_pages"]], errors="coerce"),
        "product_time_sec": pd.to_numeric(df[mapping["product_time_sec"]], errors="coerce"),
        "visitor_type": df[mapping["visitor_type"]].astype(str).str.strip().str.lower().map(VISITOR_NORMALISE),
    })
    if mapping.get("purchased") and mapping["purchased"] in df.columns:
        out["purchased"] = df[mapping["purchased"]].astype(str).str.strip().str.lower().map(
            {"true": 1, "1": 1, "yes": 1, "false": 0, "0": 0, "no": 0})
    missing = {c: int(df[mapping[c]].isna().sum()) for c in ["product_pages", "product_time_sec", "visitor_type"]}
    bad = {
        "product_pages": int((out["product_pages"].isna() & df[mapping["product_pages"]].notna()).sum()
                             + (out["product_pages"] < 0).sum() + (out["product_pages"] > LIMITS["product_pages"][1]).sum()),
        "product_time_sec": int((out["product_time_sec"].isna() & df[mapping["product_time_sec"]].notna()).sum()
                                + (out["product_time_sec"] < 0).sum()
                                + (out["product_time_sec"] > LIMITS["product_time_sec"][1]).sum()),
        "visitor_type": int((out["visitor_type"].isna() & df[mapping["visitor_type"]].notna()).sum()),
    }
    valid = (out["product_pages"].between(*LIMITS["product_pages"]) & out["product_time_sec"].between(*LIMITS["product_time_sec"])
             & out["visitor_type"].notna())
    n_valid = int(valid.sum())
    for c, k in missing.items():
        if k:
            warnings.append(f"{k} row(s) have a missing '{c}' value.")
    for c, k in bad.items():
        if k:
            warnings.append(f"{k} row(s) have an invalid '{c}' value "
                            f"({'expected New_Visitor / Returning_Visitor / Other' if c == 'visitor_type' else 'not a number or out of range'}).")
    if n_valid == 0:
        errors.append("No rows passed validation.")
    status = "invalid" if errors else ("valid_with_warnings" if warnings else "valid")
    return {"status": status, "errors": errors, "warnings": warnings, "rows": len(df), "valid_rows": n_valid,
            "skipped_rows": len(df) - n_valid, "missing": missing, "invalid": bad,
            "has_outcome": "purchased" in out}, out[valid].reset_index(drop=True)


@app.get("/api/dataset/dictionary", tags=["dataset"])
def data_dictionary():
    return {"features": DATA_DICTIONARY, "excluded": store.meta["excluded_features"],
            "scoring_point": store.meta["scoring_point"], "source": store.meta["dataset"],
            "source_url": "https://archive.ics.uci.edu/dataset/468/online+shoppers+purchasing+intention+dataset"}


@app.get("/api/dataset/summary", tags=["dataset"])
def dataset_summary():
    s = store.sessions
    desc = s[["product_pages", "product_time_sec"]].describe().round(2).to_dict()
    return {"source": store.meta["dataset"], "rows": len(s), "columns_used": FEATURES + [TARGET],
            "purchase_rate": float(s[TARGET].mean()), "missing_values": 0 if s[FEATURES].notna().all().all() else int(s[FEATURES].isna().sum().sum()),
            "visitor_counts": s["visitor_type"].value_counts().to_dict(),
            "split_counts": s["split"].value_counts().to_dict(), "numeric_summary": desc,
            "preview": [fmt_session(r, threshold()) for r in s.head(10).to_dict("records")]}


@app.post("/api/dataset/inspect", tags=["dataset"])
async def inspect_upload(file: UploadFile = File(...)):
    """Step 1: read the CSV, suggest a column mapping and show a preview. Nothing is saved."""
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(415, "Please upload a .csv file.")
    df = _read_csv(await file.read())
    mapping = _suggest_mapping(list(df.columns))
    report, _ = _validate(df, mapping)
    return {"filename": file.filename, "columns": list(df.columns), "rows": len(df), "suggested_mapping": mapping,
            "report": report, "preview": json.loads(df.head(8).to_json(orient="records"))}


@app.post("/api/dataset/upload", tags=["dataset"])
async def upload(file: UploadFile = File(...), mapping: str = Form("{}")):
    """Step 2: validate with the chosen mapping and store as a separate *analysis* dataset.
    The production training data and model are never modified."""
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(415, "Please upload a .csv file.")
    try:
        mp = json.loads(mapping) or {}
    except json.JSONDecodeError:
        raise HTTPException(400, "Column mapping is not valid JSON.")
    df = _read_csv(await file.read())
    mp = {**_suggest_mapping(list(df.columns)), **{k: v for k, v in mp.items() if v}}
    report, clean = _validate(df, mp)
    if report["status"] == "invalid":
        raise HTTPException(422, {"message": "The file failed validation.", "report": report})
    path = UPLOAD_DIR / f"{uuid.uuid4().hex}.csv"
    clean.to_csv(path, index=False)
    uid = db.x("INSERT INTO uploads(created_at,filename,rows,status,mapping,report,path) VALUES(?,?,?,?,?,?,?)",
               (now(), file.filename, report["valid_rows"], report["status"], json.dumps(mp), json.dumps(report), str(path)))
    db.notify("upload", "CSV uploaded", f"{file.filename}: {report['valid_rows']:,} valid rows")
    return {"id": uid, "filename": file.filename, "report": report, "mapping": mp,
            "message": "Stored as a separate analysis dataset. The production model and evaluation data were not changed."}


@app.get("/api/dataset/uploads", tags=["dataset"])
def list_uploads():
    rows = db.q("SELECT id,created_at,filename,rows,status,report FROM uploads ORDER BY id DESC")
    for r in rows:
        r["report"] = json.loads(r["report"])
    return {"items": rows}


def _upload_scored(upload_id: int) -> tuple[str, pd.DataFrame]:
    rows = db.q("SELECT * FROM uploads WHERE id=?", (upload_id,))
    if not rows:
        raise HTTPException(404, "Upload not found")
    df = pd.read_csv(rows[0]["path"])
    df["probability"] = store.model.predict_proba(df[FEATURES])[:, 1].round(4)
    df["predicted_purchase"] = (df["probability"] >= threshold()).astype(int)
    return rows[0]["filename"], df


@app.get("/api/dataset/uploads/{upload_id}/scored", tags=["dataset"])
def upload_scored(upload_id: int, limit: int = Query(50, ge=1, le=1000)):
    name, df = _upload_scored(upload_id)
    out = {"filename": name, "rows": len(df), "threshold": threshold(),
           "predicted_purchase_rate": float(df["predicted_purchase"].mean()),
           "items": json.loads(df.head(limit).to_json(orient="records")),
           "label": "Exploratory scores on uploaded data - not part of the model evaluation."}
    if "purchased" in df and df["purchased"].notna().any():
        d = df.dropna(subset=["purchased"])
        out["uploaded_metrics"] = metrics_at(d["purchased"].astype(int).values, d["probability"].values, threshold())
    return out


@app.delete("/api/dataset/uploads/{upload_id}", tags=["dataset"])
def delete_upload(upload_id: int):
    rows = db.q("SELECT path FROM uploads WHERE id=?", (upload_id,))
    if not rows:
        raise HTTPException(404, "Upload not found")
    from pathlib import Path
    Path(rows[0]["path"]).unlink(missing_ok=True)
    db.x("DELETE FROM uploads WHERE id=?", (upload_id,))
    return {"status": "deleted"}


# ----------------------------------------------------------------------------- exports
def _csv(df: pd.DataFrame, name: str) -> StreamingResponse:
    return StreamingResponse(iter([df.to_csv(index=False)]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _pdf(content: bytes, name: str) -> Response:
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/api/export/{report}.{fmt}", tags=["export"])
def export(report: Literal["predictions", "misclassified", "metrics", "dataset-summary", "upload"],
           fmt: Literal["csv", "pdf"], upload_id: Optional[int] = None):
    thr = threshold()
    if report == "predictions":
        df = pd.DataFrame(db.q("SELECT * FROM history ORDER BY id DESC"))
        if df.empty:
            df = pd.DataFrame(columns=["id", "created_at", "source", "session_id", "product_pages", "product_time_sec",
                                       "visitor_type", "probability", "threshold", "predicted", "note"])
        return _csv(df, "prediction_history.csv") if fmt == "csv" else _pdf(
            reports.table_pdf("Prediction history", df, "Analyst-generated predictions."), "prediction_history.pdf")
    if report == "misclassified":
        t = misclassified_frame(thr)[["session_id", "error_type", "product_pages", "product_time_sec", "visitor_type",
                                      TARGET, "predicted", "probability"]].sort_values("probability", ascending=False)
        return _csv(t, "misclassified_sessions.csv") if fmt == "csv" else _pdf(
            reports.table_pdf("Misclassified held-out sessions", t.round(3),
                              f"Test split, threshold {thr:.2f}. FP = predicted purchase, no purchase happened. "
                              "FN = purchase happened, model missed it."), "misclassified_sessions.pdf")
    if report == "metrics":
        mp = metrics_payload(thr)
        m = mp["metrics"]
        rows = [("Model", mp["model_name"]), ("Threshold", f"{thr:.3f}"), ("Precision (purchase)", f"{m['precision']:.3f}"),
                ("Recall (purchase)", f"{m['recall']:.3f}"), ("F1 (purchase)", f"{m['f1']:.3f}"),
                ("Accuracy", f"{m['accuracy']:.3f}"), ("ROC AUC", f"{m['roc_auc']:.3f}"),
                ("Average precision", f"{m['average_precision']:.3f}"),
                ("True positives", m["confusion_matrix"]["tp"]), ("False positives", m["confusion_matrix"]["fp"]),
                ("False negatives", m["confusion_matrix"]["fn"]), ("True negatives", m["confusion_matrix"]["tn"]),
                ("Training sessions", mp["train_sessions"]), ("Validation sessions", mp["validation_sessions"]),
                ("Test sessions", mp["test_sessions"])]
        df = pd.DataFrame(rows, columns=["metric", "value"])
        return _csv(df, "model_metrics.csv") if fmt == "csv" else _pdf(
            reports.table_pdf("Model performance", df, mp["evaluated_on"]), "model_metrics.pdf")
    if report == "upload":
        if upload_id is None:
            raise HTTPException(422, "upload_id is required")
        _, df = _upload_scored(upload_id)
        return _csv(df, f"upload_{upload_id}_scored.csv") if fmt == "csv" else _pdf(
            reports.table_pdf("Uploaded sessions (exploratory scores)", df.head(500)), f"upload_{upload_id}_scored.pdf")
    d = dashboard(None)
    rows = [("Total sessions", d["kpis"]["total_sessions"]), ("Purchase sessions", d["kpis"]["purchase_sessions"]),
            ("Non-purchase sessions", d["kpis"]["non_purchase_sessions"]),
            ("Conversion rate", f"{d['kpis']['conversion_rate']:.2%}"),
            ("Avg product pages", f"{d['kpis']['avg_product_pages']:.1f}"),
            ("Avg minutes on product pages", f"{d['kpis']['avg_product_minutes']:.1f}")]
    rows += [(f"Conversion - {v['visitor_type']}", f"{v['conversion_rate']:.2%} of {v['sessions']:,}") for v in d["visitors"]]
    rows += [(f"Conversion - {m['month']}", f"{m['conversion_rate']:.2%} of {m['sessions']:,}") for m in d["by_month"]]
    df = pd.DataFrame(rows, columns=["metric", "value"])
    return _csv(df, "dataset_summary.csv") if fmt == "csv" else _pdf(
        reports.table_pdf("Dataset summary", df, store.meta["dataset"]), "dataset_summary.pdf")
