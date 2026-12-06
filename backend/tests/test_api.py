"""API + ML pipeline tests. Run: pytest -q (from backend/)."""
import io
import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import main
from app.ml.features import FEATURES, TARGET

c = TestClient(main.app)
OK = {"product_pages": 25, "product_time_sec": 900, "visitor_type": "Returning_Visitor", "save_to_history": False}


@pytest.fixture(autouse=True)
def reset_threshold():
    c.post("/api/settings/reset")
    yield
    c.post("/api/settings/reset")


# ---------------- ML pipeline
def test_no_leaky_features():
    assert FEATURES == ["product_pages", "product_time_sec", "visitor_type"]
    for leaky in ["PageValues", "Revenue", TARGET]:
        assert leaky not in FEATURES


def test_splits_disjoint_and_stratified():
    s = main.store.sessions
    assert len(s) == 12330 and s["session_id"].is_unique
    counts = s["split"].value_counts()
    assert counts["train"] == 7398 and counts["test"] == 2466
    rates = s.groupby("split")[TARGET].mean()
    assert rates.max() - rates.min() < 0.005


def test_metrics_reproducible_from_test_split():
    t = main.store.test
    thr = main.store.meta["default_threshold"]
    pred = t["probability"] >= thr
    tp = int((pred & (t[TARGET] == 1)).sum()); fp = int((pred & (t[TARGET] == 0)).sum())
    m = c.get("/api/model/metrics").json()["metrics"]
    assert m["confusion_matrix"]["tp"] == tp and m["confusion_matrix"]["fp"] == fp
    assert abs(m["precision"] - tp / (tp + fp)) < 1e-9


def test_probabilities_calibrated():
    t = main.store.test
    assert abs(t["probability"].mean() - t[TARGET].mean()) < 0.03


def test_model_prediction_matches_stored_scores():
    r = main.store.test.iloc[0]
    p = main.store.model.predict_proba(pd.DataFrame([r[FEATURES].to_dict()]))[0, 1]
    assert abs(p - r["probability"]) < 1e-6


# ---------------- API
def test_health():
    assert c.get("/api/health").json()["model_loaded"] is True


def test_predict_valid_and_explanation_additive():
    r = c.post("/api/predict", json=OK)
    assert r.status_code == 200
    b = r.json()
    assert 0 <= b["probability"] <= 1 and b["predicted_class"] in (0, 1)
    total = b["explanation"]["baseline"] + sum(x["contribution"] for x in b["explanation"]["contributions"])
    assert abs(total - b["probability"]) < 0.002


@pytest.mark.parametrize("bad", [
    {**OK, "product_pages": -1}, {**OK, "product_time_sec": -5}, {**OK, "visitor_type": "Robot"},
    {**OK, "product_pages": 5000}, {**OK, "product_pages": 0, "product_time_sec": 30},
    {"product_pages": 3},
])
def test_predict_invalid(bad):
    assert c.post("/api/predict", json=bad).status_code == 422


def test_more_engagement_shifts_score():
    lo = c.post("/api/predict", json={**OK, "product_pages": 2, "product_time_sec": 20}).json()["probability"]
    hi = c.post("/api/predict", json={**OK, "product_pages": 80, "product_time_sec": 4000}).json()["probability"]
    assert hi > lo


def test_misclassified_fp_fn_from_test():
    for et, actual, pred in [("false_positive", 0, 1), ("false_negative", 1, 0)]:
        b = c.get(f"/api/model/misclassified?error_type={et}&limit=50").json()
        assert b["total"] == b["counts"][et] > 0
        for it in b["items"]:
            assert it["split"] == "test" and it["actual"] == actual and it["predicted"] == pred


def test_samples_and_session_detail():
    items = c.get("/api/sessions/samples").json()["items"]
    assert len(items) >= 8 and all(i["split"] == "test" for i in items)
    d = c.get(f"/api/sessions/{items[0]['session_id']}").json()
    assert "explanation" in d
    assert c.get("/api/sessions/NOPE").status_code == 404


def test_threshold_setting_changes_metrics():
    c.put("/api/settings", json={"threshold": 0.4})
    assert c.get("/api/model/metrics").json()["threshold"] == 0.4
    assert c.put("/api/settings", json={"threshold": 1.5}).status_code == 422


def test_upload_valid_csv_does_not_touch_model():
    before = main.store.meta["test_metrics"]["precision"]
    csv = "ProductRelated,ProductRelated_Duration,VisitorType,Revenue\n10,300,Returning_Visitor,FALSE\n50,2000,New_Visitor,TRUE\n"
    insp = c.post("/api/dataset/inspect", files={"file": ("s.csv", csv, "text/csv")}).json()
    assert insp["suggested_mapping"]["product_pages"] == "ProductRelated"
    r = c.post("/api/dataset/upload", files={"file": ("s.csv", csv, "text/csv")}, data={"mapping": "{}"})
    assert r.status_code == 200 and r.json()["report"]["valid_rows"] == 2
    uid = r.json()["id"]
    assert len(c.get(f"/api/dataset/uploads/{uid}/scored").json()["items"]) == 2
    assert main.store.meta["test_metrics"]["precision"] == before
    c.delete(f"/api/dataset/uploads/{uid}")


@pytest.mark.parametrize("name,content,code", [
    ("x.txt", "a,b\n1,2", 415), ("e.csv", "", 400), ("m.csv", "foo,bar\n1,2\n", 422),
    ("v.csv", "product_pages,product_time_sec,visitor_type\nabc,-1,alien\n", 422),
])
def test_upload_invalid(name, content, code):
    r = c.post("/api/dataset/upload", files={"file": (name, content, "text/csv")}, data={"mapping": "{}"})
    assert r.status_code == code


def test_exports():
    c.post("/api/predict", json={**OK, "save_to_history": True})
    for rep in ["predictions", "misclassified", "metrics", "dataset-summary"]:
        r = c.get(f"/api/export/{rep}.csv")
        assert r.status_code == 200 and len(pd.read_csv(io.StringIO(r.text))) > 0
        assert c.get(f"/api/export/{rep}.pdf").content[:4] == b"%PDF"


def test_dashboard_matches_dataset():
    k = c.get("/api/dashboard/summary").json()["kpis"]
    assert k["total_sessions"] == 12330 and k["purchase_sessions"] == 1908
    assert c.get("/api/dashboard/summary?months=Jan").status_code == 422
