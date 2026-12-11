from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


class Settings(Base):
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    heartbeat_interval_s: Mapped[float] = mapped_column(Float, default=4)
    heartbeat_timeout_s: Mapped[float] = mapped_column(Float, default=15)
    lease_s: Mapped[float] = mapped_column(Float, default=45)
    join_token_ttl_hours: Mapped[int] = mapped_column(Integer, default=12)
    max_chunk: Mapped[int] = mapped_column(Integer, default=1_000_000)
    max_tasks_per_job: Mapped[int] = mapped_column(Integer, default=200)
    benchmark_iters: Mapped[int] = mapped_column(Integer, default=200_000)
    max_inflight: Mapped[int] = mapped_column(Integer, default=1)


class Session(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(160), default="")
    status: Mapped[str] = mapped_column(String(16), default="created")
    join_token_hash: Mapped[str] = mapped_column(String(64))
    join_token_expires_at: Mapped[datetime] = mapped_column(DateTime)
    master_token_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    workers: Mapped[list["Worker"]] = relationship()
    jobs: Mapped[list["Job"]] = relationship()
    events: Mapped[list["EventLog"]] = relationship()


class Worker(Base):
    __tablename__ = "workers"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"), index=True)
    display_name: Mapped[str] = mapped_column(String(40))
    paused: Mapped[bool] = mapped_column(Boolean, default=False)
    connected: Mapped[bool] = mapped_column(Boolean, default=True)
    left_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    worker_token_hash: Mapped[str] = mapped_column(String(64))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime)
    missed_heartbeats: Mapped[int] = mapped_column(Integer, default=0)
    joined_at: Mapped[datetime] = mapped_column(DateTime)
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    browser: Mapped[str] = mapped_column(String(40), default="")
    device_type: Mapped[str] = mapped_column(String(16), default="unknown")
    hardware_concurrency: Mapped[int | None] = mapped_column(Integer, nullable=True)
    device_memory_gb: Mapped[float | None] = mapped_column(Float, nullable=True)
    benchmark_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_task_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    telemetry: Mapped[list["WorkerTelemetry"]] = relationship()
    task_attempts: Mapped[list["TaskAttempt"]] = relationship()


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    kind: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(24), default="queued")
    total_units: Mapped[int] = mapped_column(Integer)
    chunk_size: Mapped[int] = mapped_column(Integer)
    seed: Mapped[int] = mapped_column(Integer)
    params_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    assembled_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    tasks: Mapped[list["Task"]] = relationship()


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"), index=True)
    status: Mapped[str] = mapped_column(String(16), index=True)
    assigned_worker_id: Mapped[str | None] = mapped_column(
        ForeignKey("workers.id"), nullable=True
    )
    attempt_number: Mapped[int] = mapped_column(Integer, default=0)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    lease_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    start_unit: Mapped[int] = mapped_column(Integer)
    end_unit: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    result_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    task_attempts: Mapped[list["TaskAttempt"]] = relationship()
    results: Mapped[list["TaskResult"]] = relationship(foreign_keys="TaskResult.task_id")


class TaskAttempt(Base):
    __tablename__ = "task_attempts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), index=True)
    worker_id: Mapped[str] = mapped_column(ForeignKey("workers.id"), index=True)
    attempt_number: Mapped[int] = mapped_column(Integer)
    lease_token: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    result: Mapped["TaskResult | None"] = relationship(foreign_keys="TaskResult.attempt_id")


class TaskResult(Base):
    __tablename__ = "task_results"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), index=True)
    attempt_id: Mapped[str] = mapped_column(ForeignKey("task_attempts.id"))
    value: Mapped[int] = mapped_column(Integer)
    elapsed_ms: Mapped[float] = mapped_column(Float)
    valid: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str] = mapped_column(String(200), default="")
    payload: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)


class WorkerTelemetry(Base):
    __tablename__ = "worker_telemetry"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    worker_id: Mapped[str] = mapped_column(ForeignKey("workers.id"), index=True)
    hardware_concurrency: Mapped[int | None] = mapped_column(Integer, nullable=True)
    device_memory_gb: Mapped[float | None] = mapped_column(Float, nullable=True)
    benchmark_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_task_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    browser: Mapped[str] = mapped_column(String(40), default="")
    device_type: Mapped[str] = mapped_column(String(16), default="unknown")
    note: Mapped[str] = mapped_column(String(40), default="")
    recorded_at: Mapped[datetime] = mapped_column(DateTime)


class EventLog(Base):
    __tablename__ = "event_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"), index=True)
    level: Mapped[str] = mapped_column(String(16), default="info")
    kind: Mapped[str] = mapped_column(String(40))
    message: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, index=True)
