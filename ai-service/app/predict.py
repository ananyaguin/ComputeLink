"""Prediction-only helpers.

A trained scikit-learn model is reported only after `train` fits one and
writes holdout metrics. Otherwise every answer is a named heuristic.
Nothing here assigns a task.
"""

import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.model_selection import train_test_split

MIN_ROWS = 24
STRATEGIES = ("round_robin", "eager_claim", "ai_assisted")


def model_dir() -> Path:
    raw = os.environ.get("AI_MODEL_DIR")
    path = Path(raw) if raw else Path(__file__).resolve().parents[1] / "data"
    path.mkdir(parents=True, exist_ok=True)
    return path


_lock = threading.Lock()


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _num(value, default: float = 0.0) -> float:
    if value is None:
        return default
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if np.isnan(number):
        return default
    return number


def complexity_of(task: dict) -> float:
    supplied = task.get("complexity")
    if supplied is not None:
        return max(0.0, _num(supplied))
    if task.get("kind") == "mandelbrot":
        pixels = _num(task.get("pixels"))
        iterations = max(1.0, _num(task.get("max_iter"), 1))
        zoom = max(1.0, _num(task.get("zoom"), 1))
        return pixels * iterations / zoom
    return max(0.0, _num(task.get("units", task.get("end", 0)) ) - _num(task.get("start", 0)))


def suitability(worker: dict) -> dict:
    reasons: list[str] = []
    available = bool(worker.get("available"))
    if not available:
        reasons.append(f"{worker.get('id')} is not available, so suitability is 0.")
        return {"worker_id": worker.get("id"), "score": 0.0, "method": "heuristic", "reasons": reasons}
    reliability = _clamp(_num(worker.get("heartbeat_reliability"), 1.0), 0.0, 1.0)
    missed = _num(worker.get("missed_heartbeats"))
    if "heartbeat_reliability" not in worker:
        reliability = 1.0 / (1.0 + missed)
        reasons.append(f"Heartbeat reliability {reliability:.2f} comes from {int(missed)} missed beats.")
    else:
        reasons.append(f"Heartbeat reliability is {reliability:.2f}.")
    failures = _num(worker.get("recent_failures"))
    inflight = _num(worker.get("inflight"))
    benchmark = worker.get("benchmark_ms")
    if benchmark is None or _num(benchmark) <= 0:
        speed = 0.5
        reasons.append("No benchmark, so the speed factor is 0.5.")
    else:
        speed = 1.0 / (1.0 + _num(benchmark) / 1000.0)
        reasons.append(f"Benchmark {_num(benchmark):.0f} ms gives speed factor {speed:.2f}. Lower time scores higher.")
    load = 1.0 / (1.0 + inflight)
    failure_factor = 1.0 / (1.0 + failures)
    score = round(reliability * speed * load * failure_factor, 4)
    reasons.append(f"In-flight tasks {int(inflight)} give load factor {load:.2f}.")
    reasons.append(f"Recent failures {int(failures)} give failure factor {failure_factor:.2f}.")
    reasons.append("Score = reliability × speed × load × failure factor. This is a heuristic, not a trained model.")
    return {"worker_id": worker.get("id"), "score": score, "method": "heuristic", "reasons": reasons}


def _history_for(worker_id: str, kind: str, history: list[dict]) -> list[dict]:
    return [
        row
        for row in history
        if row.get("worker_id") == worker_id and row.get("kind") == kind and row.get("elapsed_ms") is not None
    ]


def duration_heuristic(worker: dict, task: dict, history: list[dict], benchmark_iters: float) -> dict:
    kind = str(task.get("kind") or "hash_chain")
    complexity = complexity_of(task)
    rows = _history_for(str(worker.get("id")), kind, history)
    base = {
        "worker_id": worker.get("id"),
        "task_id": task.get("id"),
        "method": "insufficient_data",
        "predicted_ms": None,
        "samples": len(rows),
        "model_version": None,
        "reasons": [],
    }
    if len(rows) >= 3:
        ratios = []
        for row in rows:
            past = _num(row.get("complexity"), complexity or 1)
            if past <= 0:
                continue
            ratios.append(_num(row["elapsed_ms"]) * (complexity / past if complexity else 1))
        if ratios:
            predicted = float(np.mean(ratios))
            base.update(
                {
                    "method": "heuristic",
                    "predicted_ms": round(predicted, 2),
                    "reasons": [
                        f"{len(ratios)} finished {kind} tasks from this worker were scaled by complexity.",
                        "This is a historical average, not a trained model.",
                    ],
                }
            )
            return base
    benchmark = worker.get("benchmark_ms")
    iters = _num(benchmark_iters)
    units = complexity if kind == "hash_chain" else 0
    if kind == "hash_chain" and benchmark is not None and _num(benchmark) > 0 and iters > 0:
        predicted = _num(benchmark) * (units / iters)
        base.update(
            {
                "method": "heuristic",
                "predicted_ms": round(predicted, 2),
                "reasons": [
                    f"Hash-chain estimate is benchmark {_num(benchmark):.0f} ms × {units:.0f} / {iters:.0f} benchmark steps.",
                    "Not enough finished tasks to average. This is not a trained model.",
                ],
            }
        )
        return base
    base["reasons"] = [
        f"Fewer than 3 measured {kind} durations for this worker, and the benchmark does not cover this task kind.",
        "No duration number is returned.",
    ]
    return base


def failure_heuristic(worker: dict) -> dict:
    missed = _num(worker.get("missed_heartbeats"))
    disconnects = _num(worker.get("disconnect_count"))
    failures = _num(worker.get("recent_failures"))
    reliability = _clamp(_num(worker.get("heartbeat_reliability"), 1.0 / (1.0 + missed)), 0.0, 1.0)
    available = 1.0 if worker.get("available") else 0.0
    missed_term = _clamp(missed / 5.0, 0.0, 1.0)
    disconnect_term = _clamp(disconnects / 5.0, 0.0, 1.0)
    failure_term = _clamp(failures / 5.0, 0.0, 1.0)
    risk = round(
        _clamp(0.35 * missed_term + 0.25 * disconnect_term + 0.25 * failure_term + 0.15 * (1.0 - available), 0.0, 1.0),
        4,
    )
    return {
        "worker_id": worker.get("id"),
        "risk": risk,
        "method": "heuristic",
        "model_version": None,
        "reasons": [
            "This is the risk of the worker becoming unavailable to ComputeLink, not a hardware-failure prediction.",
            "Heartbeat latency samples are not in this input, so the estimate uses missed beats, logged disconnects, task failures, and current availability.",
            f"Missed beats {int(missed)}, disconnects {int(disconnects)}, recent task failures {int(failures)}, heartbeat reliability {reliability:.2f}.",
            "Risk = 0.35×missed + 0.25×disconnects + 0.25×task failures + 0.15×offline. Each count is capped at 5.",
        ],
    }


def _duration_frame(rows: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    frame["complexity"] = frame.get("complexity", 0)
    frame["benchmark_ms"] = frame.get("benchmark_ms", np.nan)
    frame["inflight"] = frame.get("inflight", 0)
    frame["missed_heartbeats"] = frame.get("missed_heartbeats", 0)
    for column in ("complexity", "benchmark_ms", "inflight", "missed_heartbeats", "elapsed_ms"):
        frame[column] = pd.to_numeric(frame[column], errors="coerce")
    return frame.dropna(subset=["elapsed_ms", "complexity"])


def _failure_frame(rows: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    for column in ("missed_heartbeats", "disconnect_count", "recent_failures", "heartbeat_reliability", "inflight"):
        if column not in frame:
            frame[column] = 0
        frame[column] = pd.to_numeric(frame[column], errors="coerce").fillna(0)
    frame["became_unavailable"] = frame.get("became_unavailable", False).astype(bool)
    return frame


def synthetic_rows(count: int = 48) -> list[dict]:
    """Labeled stand-in rows. They are not production observations."""
    rows = []
    for index in range(count):
        complexity = 1_000 * (index + 1)
        benchmark = 20 + (index % 5) * 10
        rows.append(
            {
                "elapsed_ms": round(complexity / 40 + benchmark, 3),
                "complexity": complexity,
                "benchmark_ms": benchmark,
                "inflight": index % 3,
                "missed_heartbeats": index % 2,
                "heartbeat_reliability": 1,
                "recent_failures": 0,
                "disconnect_count": 0,
                "became_unavailable": index % 2 == 0,
            }
        )
    return rows


def train(rows: list[dict], source: str = "measured") -> dict:
    duration_rows = [row for row in rows if row.get("elapsed_ms") is not None]
    failure_rows = [row for row in rows if "became_unavailable" in row]
    report: dict = {
        "duration": {"trained": False, "reason": f"Need at least {MIN_ROWS} duration rows."},
        "failure": {"trained": False, "reason": f"Need at least {MIN_ROWS} rows and both outcomes."},
    }
    with _lock:
        directory = model_dir()
        meta = _read_meta(directory)
        if len(duration_rows) >= MIN_ROWS:
            frame = _duration_frame(duration_rows)
            if len(frame) >= MIN_ROWS:
                features = frame[["complexity", "benchmark_ms", "inflight", "missed_heartbeats"]].fillna(-1.0)
                target = frame["elapsed_ms"]
                train_x, test_x, train_y, test_y = train_test_split(features, target, test_size=0.25, random_state=0)
                compared: dict[str, dict] = {}
                for name, model in (
                    ("linear", LinearRegression()),
                    ("gradient_boosting", GradientBoostingRegressor(random_state=0, n_estimators=40, max_depth=2)),
                ):
                    model.fit(train_x, train_y)
                    predicted = model.predict(test_x)
                    mae = float(np.mean(np.abs(predicted - test_y.to_numpy())))
                    ss_res = float(np.sum((test_y.to_numpy() - predicted) ** 2))
                    ss_tot = float(np.sum((test_y.to_numpy() - float(np.mean(test_y))) ** 2))
                    r2 = 0.0 if ss_tot == 0 else 1.0 - ss_res / ss_tot
                    compared[name] = {"mae": mae, "r2": r2, "model": model}
                chosen = min(compared, key=lambda name: (compared[name]["mae"], 0 if name == "linear" else 1))
                version = int(meta.get("duration_version", 0)) + 1
                joblib.dump(compared[chosen]["model"], directory / "duration.joblib")
                meta["duration_version"] = version
                meta["duration_model"] = chosen
                meta["duration_rows"] = int(len(frame))
                meta["duration_mae"] = round(compared[chosen]["mae"], 3)
                meta["duration_r2"] = round(compared[chosen]["r2"], 4)
                meta["duration_compared_mae_ms"] = {name: round(row["mae"], 3) for name, row in compared.items()}
                meta["duration_trained_at"] = datetime.now(timezone.utc).isoformat()
                report["duration"] = {
                    "trained": True,
                    "version": version,
                    "model": chosen,
                    "rows": int(len(frame)),
                    "holdout_mae_ms": round(compared[chosen]["mae"], 3),
                    "holdout_r2": round(compared[chosen]["r2"], 4),
                    "compared_mae_ms": meta["duration_compared_mae_ms"],
                }
        if len(failure_rows) >= MIN_ROWS:
            frame = _failure_frame(failure_rows)
            labels = frame["became_unavailable"]
            if len(frame) >= MIN_ROWS and labels.nunique() >= 2:
                features = frame[
                    ["missed_heartbeats", "disconnect_count", "recent_failures", "heartbeat_reliability", "inflight"]
                ]
                train_x, test_x, train_y, test_y = train_test_split(
                    features, labels.astype(int), test_size=0.25, random_state=0, stratify=labels.astype(int)
                )
                model = LogisticRegression(max_iter=200)
                model.fit(train_x, train_y)
                accuracy = float(model.score(test_x, test_y))
                version = int(meta.get("failure_version", 0)) + 1
                joblib.dump(model, directory / "failure.joblib")
                meta["failure_version"] = version
                meta["failure_rows"] = int(len(frame))
                meta["failure_holdout_accuracy"] = round(accuracy, 4)
                meta["failure_trained_at"] = datetime.now(timezone.utc).isoformat()
                report["failure"] = {
                    "trained": True,
                    "version": version,
                    "rows": int(len(frame)),
                    "holdout_accuracy": round(accuracy, 4),
                }
            elif labels.nunique() < 2:
                report["failure"] = {"trained": False, "reason": "Both available and unavailable outcomes are required."}
        meta["data_source"] = source if source in {"measured", "synthetic"} else "measured"
        if meta["data_source"] == "synthetic":
            meta["note"] = "Holdout metrics describe synthetic rows generated for training practice. They are not production observations."
        else:
            meta["note"] = "Holdout metrics describe the measured rows submitted to /v1/train. They are not a scheduling experiment."
        (directory / "meta.json").write_text(json.dumps(meta, indent=2))
    return report


def _read_meta(directory: Path) -> dict:
    path = directory / "meta.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text())


def status() -> dict:
    directory = model_dir()
    meta = _read_meta(directory)
    return {
        "duration_trained": (directory / "duration.joblib").exists() and "duration_version" in meta,
        "failure_trained": (directory / "failure.joblib").exists() and "failure_version" in meta,
        "duration_version": meta.get("duration_version"),
        "failure_version": meta.get("failure_version"),
        "duration_model": meta.get("duration_model"),
        "duration_holdout_mae_ms": meta.get("duration_mae"),
        "duration_holdout_r2": meta.get("duration_r2"),
        "duration_compared_mae_ms": meta.get("duration_compared_mae_ms"),
        "failure_holdout_accuracy": meta.get("failure_holdout_accuracy"),
        "duration_rows": meta.get("duration_rows"),
        "failure_rows": meta.get("failure_rows"),
        "data_source": meta.get("data_source"),
        "note": meta.get("note")
        or "A model is trained only after /v1/train succeeds. Heuristics are used until then. Synthetic rows are not production observations.",
    }


def _duration_features(worker: dict, task: dict) -> pd.DataFrame:
    benchmark = worker.get("benchmark_ms")
    return pd.DataFrame(
        [
            {
                "complexity": complexity_of(task),
                "benchmark_ms": -1.0 if benchmark is None else _num(benchmark),
                "inflight": _num(worker.get("inflight")),
                "missed_heartbeats": _num(worker.get("missed_heartbeats")),
            }
        ]
    )


def _failure_features(worker: dict) -> pd.DataFrame:
    missed = _num(worker.get("missed_heartbeats"))
    return pd.DataFrame(
        [
            {
                "missed_heartbeats": missed,
                "disconnect_count": _num(worker.get("disconnect_count")),
                "recent_failures": _num(worker.get("recent_failures")),
                "heartbeat_reliability": _clamp(
                    _num(worker.get("heartbeat_reliability"), 1.0 / (1.0 + missed)), 0.0, 1.0
                ),
                "inflight": _num(worker.get("inflight")),
            }
        ]
    )


def predict_duration(worker: dict, task: dict, history: list[dict], benchmark_iters: float) -> dict:
    heuristic = duration_heuristic(worker, task, history, benchmark_iters)
    directory = model_dir()
    model_path = directory / "duration.joblib"
    meta = _read_meta(directory)
    if not model_path.exists() or "duration_version" not in meta:
        return heuristic
    with _lock:
        model = joblib.load(model_path)
    predicted = float(model.predict(_duration_features(worker, task))[0])
    predicted = max(0.0, predicted)
    reasons = [
        f"{meta.get('duration_model', 'trained')} version {meta['duration_version']} predicted {predicted:.1f} ms.",
        f"It was trained on {meta.get('duration_rows')} submitted rows. Holdout MAE was {meta.get('duration_mae')} ms, R² {meta.get('duration_r2')}.",
    ]
    if meta.get("data_source") == "synthetic":
        reasons.append("The holdout figures come from synthetic rows, not production observations.")
    if heuristic["predicted_ms"] is not None:
        reasons.append(f"The heuristic estimate is {heuristic['predicted_ms']} ms ({heuristic['method']}).")
    reasons.append("Java, or whichever coordinator is running, still decides whether to use this number.")
    return {
        "worker_id": worker.get("id"),
        "task_id": task.get("id"),
        "method": "trained",
        "predicted_ms": round(predicted, 2),
        "samples": heuristic["samples"],
        "model_version": meta["duration_version"],
        "heuristic_ms": heuristic["predicted_ms"],
        "reasons": reasons,
    }


def predict_failure(worker: dict) -> dict:
    heuristic = failure_heuristic(worker)
    directory = model_dir()
    model_path = directory / "failure.joblib"
    meta = _read_meta(directory)
    if not model_path.exists() or "failure_version" not in meta:
        return heuristic
    with _lock:
        model = joblib.load(model_path)
    probability = float(model.predict_proba(_failure_features(worker))[0][1])
    return {
        "worker_id": worker.get("id"),
        "risk": round(_clamp(probability, 0.0, 1.0), 4),
        "method": "trained",
        "model_version": meta["failure_version"],
        "heuristic_risk": heuristic["risk"],
        "reasons": [
            "This estimates the chance the worker becomes unavailable to ComputeLink. It is not a hardware-failure prediction.",
            f"Logistic regression version {meta['failure_version']} probability {probability:.2f}.",
            f"Trained on {meta.get('failure_rows')} rows. Holdout accuracy {meta.get('failure_holdout_accuracy')}.",
            f"The heuristic risk is {heuristic['risk']}.",
        ],
    }


def recommend(workers: list[dict], tasks: list[dict], history: list[dict], benchmark_iters: float) -> dict:
    pending = [task for task in tasks if task.get("status") in {"PENDING", "REQUEUED", None}]
    task = pending[0] if pending else None
    scored = []
    for worker in workers:
        fit = suitability(worker)
        risk = predict_failure(worker)
        duration = (
            predict_duration(worker, task, history, benchmark_iters)
            if task is not None
            else {"predicted_ms": None, "method": "insufficient_data", "reasons": ["No task to time."]}
        )
        predicted = duration.get("predicted_ms")
        expected = None if predicted is None else round(predicted * (1.0 + risk["risk"]) * (1.0 + _num(worker.get("inflight"))), 2)
        scored.append(
            {
                "worker_id": worker.get("id"),
                "eligible": bool(worker.get("available")),
                "suitability": fit["score"],
                "failure_risk": risk["risk"],
                "failure_method": risk["method"],
                "predicted_ms": predicted,
                "duration_method": duration.get("method"),
                "expected_ms": expected,
                "reasons": fit["reasons"] + risk["reasons"] + duration.get("reasons", []),
            }
        )
    eligible = [row for row in scored if row["eligible"]]
    ranked = sorted(
        eligible,
        key=lambda row: (
            row["expected_ms"] is None,
            row["expected_ms"] if row["expected_ms"] is not None else 0,
            -row["suitability"],
        ),
    )
    chosen = ranked[0] if task is not None and ranked else None
    avoided = [row for row in scored if chosen is None or row["worker_id"] != chosen["worker_id"]]
    why = []
    if not tasks:
        why.append("No task was supplied, so there is no allocation recommendation.")
    elif task is None:
        why.append("No pending or requeued task, so there is no allocation recommendation.")
    elif chosen is None:
        why.append("No available worker. Nothing was selected.")
    else:
        why.append(
            f"Recommended {chosen['worker_id']} for task {task.get('id')} because its expected time is {chosen['expected_ms']} ms."
        )
        why.append("Expected time is predicted duration × (1 + failure risk) × (1 + in-flight tasks).")
        why.append("This is a recommendation. The service does not assign the task.")
        if chosen["duration_method"] != "trained":
            why.append("The duration figure is a heuristic. A trained duration model is not in use.")
    if task is not None:
        for row in avoided:
            if not row["eligible"]:
                why.append(f"Avoided {row['worker_id']}: not available.")
            elif chosen is not None and row["expected_ms"] is not None and chosen["expected_ms"] is not None:
                why.append(
                    f"Avoided {row['worker_id']}: expected {row['expected_ms']} ms versus {chosen['expected_ms']} ms for the recommendation."
                )
            else:
                why.append(f"Avoided {row['worker_id']}: no comparable duration, suitability {row['suitability']}.")
    return {
        "applied": False,
        "task_id": None if task is None else task.get("id"),
        "recommended_worker_id": None if chosen is None else chosen["worker_id"],
        "workers": scored,
        "reasons": why,
        "models": status(),
    }


def score_runs(runs: list[dict]) -> dict:
    grouped: dict[str, list[dict]] = {name: [] for name in STRATEGIES}
    unknown = 0
    for run in runs:
        name = run.get("strategy")
        if name not in grouped:
            unknown += 1
            continue
        grouped[name].append(run)
    summary = {}
    for name in STRATEGIES:
        rows = grouped[name]
        if not rows:
            summary[name] = {"runs": 0, "note": "no recorded runs"}
            continue
        summary[name] = {
            "runs": len(rows),
            "mean_job_ms": round(float(np.mean([_num(row.get("job_ms")) for row in rows])), 2),
            "mean_task_ms": _mean_task(rows),
            "mean_retries": round(float(np.mean([_num(row.get("retries")) for row in rows])), 2),
            "mean_recovery_ms": round(float(np.mean([_num(row.get("recovery_ms")) for row in rows])), 2),
            "fairness_spread": _fairness(rows),
        }
    return {
        "strategies": summary,
        "ignored_runs": unknown,
        "note": "Figures are averages of the runs submitted to this call. None were invented.",
    }


def _mean_task(rows: list[dict]) -> float | None:
    samples = []
    for row in rows:
        for value in row.get("task_durations") or []:
            samples.append(_num(value))
    if not samples:
        return None
    return round(float(np.mean(samples)), 2)


def _fairness(rows: list[dict]) -> float | None:
    spreads = []
    for row in rows:
        counts = row.get("worker_task_counts") or {}
        if not counts:
            continue
        values = [_num(value) for value in counts.values()]
        spreads.append(max(values) - min(values))
    if not spreads:
        return None
    return round(float(np.mean(spreads)), 2)
