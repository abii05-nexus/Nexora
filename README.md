# Nexora – Online Store Session Explorer

An analyst tool that estimates how likely one browsing session is to end in a purchase. It uses three inputs: **product pages viewed**, **time on product pages** and **visitor type**. The model is trained on the real **UCI Online Shoppers Purchasing Intention** dataset (12,330 sessions).

## Quick start

```bash
# 1. Backend (Python 3.11+)
cd backend
pip install -r requirements.txt
python -m app.ml.train            # optional: artifacts are already included; re-creates them reproducibly (seed 42)
uvicorn app.main:app --port 8000  # API docs: http://localhost:8000/docs
```

```bash
# 2. Frontend (Node 20+), in a second terminal
cd frontend
npm install
VITE_BACKEND=server VITE_API_URL=http://localhost:8000 npm run dev   # http://localhost:5173
```

Tests:

```bash
cd backend && python -m pytest -q          # 24 API + ML pipeline tests
cd frontend && ROUTER=browser BASE_URL=http://localhost:5173 node e2e/workflows.mjs   # 14 browser checks against the real backend
cd frontend && npx tsx e2e/parity.test.ts  # in-browser model matches scikit-learn
```

## Browser-only build (no server needed)

`npm run build` in `frontend/` produces a static site in `frontend/dist/` that runs the same trained model inside the browser (exported by `python -m app.ml.export_web`; parity with scikit-learn is tested). It can be hosted anywhere or opened from a shared link. To use the Python API instead, build with `VITE_BACKEND=server`; `VITE_API_URL` selects its base URL and defaults to `https://nexora-y5b0.onrender.com`.

## Architecture

```
frontend/  React 19 + TypeScript + Tailwind v4 + Recharts + lucide + sonner (Vite)
  src/lib/api.ts          typed API client (the only place that talks to the backend)
  src/components/         Layout (sidebar/top bar/help), SessionForm, Explanation, SessionTable, SessionDetail, ui kit
  src/pages/              Dashboard, Explorer, Predict (predict / what-if / history), Performance, Misclassified, Dataset, Settings
backend/   FastAPI + Pydantic + scikit-learn + SQLite
  app/ml/features.py      single source of truth for features + preprocessing (shared by training and serving)
  app/ml/train.py         split → compare 3 models → calibrate → pick threshold → evaluate once on test → save
  app/ml/explain.py       exact Shapley values (3 features → all 8 coalitions, no sampling)
  app/main.py             REST API (validation, scoring, metrics, misclassified, dashboard, uploads, exports)
  app/store.py            loads artifacts; SQLite for history, settings, uploads, notifications
  artifacts/              model.joblib, metadata.json (all reported metrics), sessions_scored.csv
```

Main endpoints: `GET /api/health`, `GET /api/sessions`, `GET /api/sessions/samples`, `GET /api/sessions/{id}`, `POST /api/predict`, `GET /api/model/metrics`, `GET /api/model/misclassified`, `GET /api/model/info`, `POST /api/dataset/inspect`, `POST /api/dataset/upload`, `GET /api/export/{report}.{csv|pdf}`. Every number in the UI comes from these endpoints. Nothing is hardcoded in the frontend.

## Machine-learning protocol

| Step | What was done |
|---|---|
| Data | UCI file (12,330 rows, 15.5% purchases, no missing values). Missing numerics would be imputed as 0; unknown visitor types map to `Other`. |
| Split | Stratified 60 / 20 / 20 train / validation / test, seed 42. |
| Preprocessing | `log1p` on the skewed counts and durations, standard scaling for logistic regression, one-hot visitor type. All inside one sklearn `Pipeline`, so serving reuses it exactly. |
| Imbalance | `class_weight="balanced"` on every candidate. |
| Models compared | Logistic Regression, Decision Tree, Random Forest, compared on **validation average precision** (area under the precision-recall curve). Random Forest won (0.291 vs 0.279 / 0.262). |
| Calibration | Balanced weights inflate the raw scores (mean around 0.43 against a 15% base rate), so a sigmoid calibration is fitted on the validation split. On the test split, the mean predicted probability is 15.4% and the actual rate is 15.5%. |
| Threshold | Chosen on validation to maximise F1: **20.6%**. It can be changed in Settings and is stored in SQLite. |
| Final evaluation | Held-out test split, used once. |

### Held-out test results (2,466 sessions, threshold 20.6%)

| Precision (purchase) | Recall (purchase) | F1 | Accuracy | ROC AUC | Avg precision |
|---|---|---|---|---|---|
| 0.283 | 0.469 | 0.353 | 0.734 | 0.714 | 0.307 |

Confusion matrix: TP 179 · FP 453 · FN 203 · TN 1,631.

**Honest read:** three leak-free browsing signals give a useful but weak signal. Flagged sessions buy about 1.8× as often as average, but the model cannot separate buyers from browsers reliably. Accuracy is below the 84.5% you would get by always predicting "no purchase", because the threshold deliberately trades accuracy for catching buyers.

## Data availability and leakage

**Scoring point:** the end of the browsing session, before the purchase outcome is recorded.

| Input (UCI column) | Meaning | Available when | At scoring? | Leakage risk |
|---|---|---|---|---|
| `ProductRelated` → product_pages | Product pages opened | Accumulates; final at session end | Yes | Low: browsing only, not checkout |
| `ProductRelated_Duration` → product_time_sec | Seconds on product pages | Accumulates; final at session end | Yes | Low |
| `VisitorType` → visitor_type | New / Returning / Other | Session start | Yes | None |
| `Revenue` → purchased | **Target** | After the session | No | It *is* the outcome |

Excluded on purpose:
- **`PageValues`** is Google Analytics' page value, computed from completed transactions, so it partly encodes the outcome. It is the strongest predictor in most published work on this dataset, and that strength is exactly why it is excluded.
- `ExitRates` and `BounceRates` are site-wide aggregates that include future visits.
- The remaining columns (`Administrative`, `Informational`, month, OS, browser and so on) are kept out to stay within the small input set. The dashboard still uses them for context.

## Explanations

Each prediction shows **exact Shapley values**. With 3 features, all 2³ coalitions are evaluated against a 200-session training background in one batched model call. The contributions add up exactly from the average session's score to this session's score. The UI labels them as model associations, not causes, and the what-if simulator carries the same warning.

## Uploads

CSV uploads are a two-step process: inspect (auto column mapping plus preview), then validate and store. Uploaded rows are saved as **separate analysis datasets** and scored for exploration only. They never retrain the model, replace the evaluation data or change the reported metrics.

## Dataset source

Sakar, C.O., Polat, S.O., Katircioglu, M. et al. (2018). *Real-time prediction of online shoppers' purchasing intention using multilayer perceptron and LSTM recurrent neural networks.* UCI ML Repository, dataset 468. The file in `backend/data/` was obtained from a public GitHub mirror, because the UCI site was unreachable from the build environment. It has the same row count and class balance as the official release.
# Nexora
