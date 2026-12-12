"""Prediction API. This process does not assign tasks or own sessions."""

import os
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from . import predict

app = FastAPI(
    title="ComputeLink AI",
    version="1.0.0",
    summary="Suitability, duration, and unavailability predictions. The coordinator decides allocation.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def require_ai_token(request: Request, call_next):
    expected = os.environ.get("COMPUTELINK_AI_TOKEN", "")
    if expected and request.url.path != "/v1/health":
        if request.headers.get("x-ai-token") != expected:
            return JSONResponse(status_code=401, content={"detail": "prediction service rejected the caller"})
    return await call_next(request)


class WorkerIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=64)
    available: bool = False
    benchmark_ms: float | None = Field(default=None, ge=0, le=600_000)
    inflight: int = Field(default=0, ge=0, le=100)
    missed_heartbeats: int = Field(default=0, ge=0, le=10_000)
    heartbeat_reliability: float | None = Field(default=None, ge=0, le=1)
    recent_failures: int = Field(default=0, ge=0, le=10_000)
    disconnect_count: int = Field(default=0, ge=0, le=10_000)


class TaskIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=64)
    kind: str = "hash_chain"
    status: str | None = None
    complexity: float | None = Field(default=None, ge=0, le=1_000_000_000)
    units: float | None = Field(default=None, ge=0, le=1_000_000_000)
    pixels: float | None = Field(default=None, ge=0, le=100_000_000)
    max_iter: float | None = Field(default=None, ge=0, le=1_000_000)
    zoom: float | None = Field(default=None, ge=1, le=10_000)


class HistoryIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    worker_id: str
    kind: str
    complexity: float = Field(ge=0, le=1_000_000_000)
    elapsed_ms: float = Field(ge=0, le=3_600_000)


class RecommendIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    workers: list[WorkerIn] = Field(max_length=100)
    tasks: list[TaskIn] = Field(default_factory=list, max_length=500)
    history: list[HistoryIn] = Field(default_factory=list, max_length=5_000)
    benchmark_iters: float = Field(default=200_000, gt=0, le=10_000_000)


class TrainRow(BaseModel):
    model_config = ConfigDict(extra="ignore")
    elapsed_ms: float | None = Field(default=None, ge=0, le=3_600_000)
    complexity: float | None = Field(default=None, ge=0, le=1_000_000_000)
    benchmark_ms: float | None = Field(default=None, ge=0, le=600_000)
    inflight: int = Field(default=0, ge=0, le=100)
    missed_heartbeats: int = Field(default=0, ge=0, le=10_000)
    heartbeat_reliability: float = Field(default=1, ge=0, le=1)
    recent_failures: int = Field(default=0, ge=0, le=10_000)
    disconnect_count: int = Field(default=0, ge=0, le=10_000)
    became_unavailable: bool | None = None


class TrainIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: list[TrainRow] = Field(max_length=20_000)
    source: Literal["measured", "synthetic"] = "measured"


class RunIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    strategy: str
    job_ms: float = Field(ge=0, le=86_400_000)
    task_durations: list[float] = Field(default_factory=list, max_length=5_000)
    retries: float = Field(default=0, ge=0, le=100_000)
    recovery_ms: float = Field(default=0, ge=0, le=86_400_000)
    worker_task_counts: dict[str, float] = Field(default_factory=dict)


class ScoreIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    runs: list[RunIn] = Field(max_length=1_000)


def _dump_workers(workers: list[WorkerIn]) -> list[dict]:
    return [worker.model_dump() for worker in workers]


def _dump_tasks(tasks: list[TaskIn]) -> list[dict]:
    return [task.model_dump() for task in tasks]


@app.get("/v1/health")
def health() -> dict:
    return {"ok": True, "role": "prediction", "assigns_tasks": False}


@app.get("/v1/models")
def models() -> dict:
    return predict.status()


@app.post("/v1/workers/suitability")
def suitability(body: WorkerIn) -> dict:
    return predict.suitability(body.model_dump())


@app.post("/v1/tasks/duration")
def duration(body: RecommendIn) -> dict:
    if not body.workers or not body.tasks:
        return {"predictions": [], "reason": "A worker and a task are required."}
    history = [row.model_dump() for row in body.history]
    return {
        "predictions": [
            predict.predict_duration(worker.model_dump(), task.model_dump(), history, body.benchmark_iters)
            for worker in body.workers
            for task in body.tasks[:1]
        ]
    }


@app.post("/v1/workers/failure-risk")
def failure_risk(body: WorkerIn) -> dict:
    return predict.predict_failure(body.model_dump())


@app.post("/v1/allocate/recommend")
def recommend(body: RecommendIn) -> dict:
    return predict.recommend(
        _dump_workers(body.workers),
        _dump_tasks(body.tasks),
        [row.model_dump() for row in body.history],
        body.benchmark_iters,
    )


@app.post("/v1/train")
def train(body: TrainIn) -> dict:
    return predict.train([row.model_dump() for row in body.rows], body.source)


@app.post("/v1/experiments/score")
def score(body: ScoreIn) -> dict:
    return predict.score_runs([run.model_dump() for run in body.runs])


@app.get("/v1/report")
def report() -> dict:
    current = predict.status()
    lines = [
        "# ComputeLink prediction report",
        "",
        "No scheduling experiment is stored in this service.",
        "Round-robin, eager-claim, and AI-assisted job times are compared only when you POST measured runs to /v1/experiments/score.",
        "An empty submission does not produce a winner.",
        "",
        f"Duration model trained: {current['duration_trained']}.",
        f"Unavailability model trained: {current['failure_trained']}.",
    ]
    if current["duration_trained"]:
        lines.append(
            f"Duration holdout on the rows last submitted to /v1/train: MAE {current['duration_holdout_mae_ms']} ms, R² {current['duration_holdout_r2']}, n={current['duration_rows']}."
        )
    else:
        lines.append("Duration answers use the historical average or the hash-chain benchmark ratio until 24 measured rows are trained.")
    if current["failure_trained"]:
        lines.append(
            f"Unavailability holdout accuracy on the rows last submitted to /v1/train: {current['failure_holdout_accuracy']}, n={current['failure_rows']}."
        )
    else:
        lines.append("Unavailability answers use the heartbeat and failure heuristic. That is not a hardware-failure detector.")
    lines.append("The running coordinator still assigns work. This service only returns numbers and reasons.")
    return {"markdown": "\n".join(lines), "models": current}
