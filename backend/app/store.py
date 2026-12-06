"""Model artifacts + SQLite persistence (prediction history, settings, uploads, notifications)."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

import joblib
import pandas as pd

from .ml.explain import background_sample
from .ml.features import TARGET

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "artifacts"
DB_PATH = Path(os.environ.get("NEXORA_DB", str(ROOT / "nexora.db")))
UPLOAD_DIR = ROOT / "uploads"


class ModelStore:
    def __init__(self) -> None:
        if not (ART / "model.joblib").exists():
            raise RuntimeError("Model not trained. Run: python -m app.ml.train")
        # Safe: loads only the artifact produced locally by app.ml.train, never user uploads.
        self.model = joblib.load(ART / "model.joblib")
        # Single-threaded inference: requests score tiny batches, where thread start-up dominates.
        for est in getattr(self.model, "calibrated_classifiers_", []):
            inner = getattr(est.estimator, "estimator", est.estimator)
            if hasattr(inner, "named_steps"):
                inner.named_steps["model"].set_params(n_jobs=1)
        self.meta = json.loads((ART / "metadata.json").read_text())
        self.sessions = pd.read_csv(ART / "sessions_scored.csv")
        self.sessions[TARGET] = self.sessions[TARGET].astype(int)
        self.test = self.sessions[self.sessions["split"] == "test"].reset_index(drop=True)
        self.background = background_sample(self.sessions[self.sessions["split"] == "train"])


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class DB:
    def __init__(self, path: Path = DB_PATH) -> None:
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS history(
              id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, source TEXT, session_id TEXT,
              product_pages INTEGER, product_time_sec REAL, visitor_type TEXT,
              probability REAL, threshold REAL, predicted INTEGER, note TEXT);
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE IF NOT EXISTS uploads(
              id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, filename TEXT, rows INTEGER,
              status TEXT, mapping TEXT, report TEXT, path TEXT);
            CREATE TABLE IF NOT EXISTS notifications(
              id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, kind TEXT, title TEXT, body TEXT, read INTEGER DEFAULT 0);
            """
        )
        self.conn.commit()

    def q(self, sql: str, args: tuple = ()) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def x(self, sql: str, args: tuple = ()) -> int:
        with self.lock:
            cur = self.conn.execute(sql, args)
            self.conn.commit()
            return cur.lastrowid

    def get_setting(self, key: str, default):
        rows = self.q("SELECT value FROM settings WHERE key=?", (key,))
        return json.loads(rows[0]["value"]) if rows else default

    def set_setting(self, key: str, value) -> None:
        self.x("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, json.dumps(value)))

    def notify(self, kind: str, title: str, body: str = "") -> None:
        self.x("INSERT INTO notifications(created_at,kind,title,body) VALUES(?,?,?,?)", (now(), kind, title, body))
