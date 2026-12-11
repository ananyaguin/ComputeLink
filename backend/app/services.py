import base64
import hashlib
import hmac
import json
import secrets
import threading
import uuid
from datetime import timedelta
from urllib.parse import quote

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DB

from . import clock, models
from .compute import MAX_TILE_PIXELS, choose_grid, fold_bytes, hash_chain, spot_ok, tile_rect
from .config import CONSENT_TEXT, WORK_DESCRIPTION, frontend_port, host_for_url, lan_ip
from .hub import close_worker, hub, publish

MAX_ATTEMPTS = 5

# ponytail: one process lock around coordinator writes. SQLite already has one
# writer; this also keeps claim/lease races ordered. Split by session if this
# process is no longer the only coordinator.
lock = threading.RLock()

TASK_STATUSES = ("PENDING", "ASSIGNED", "RUNNING", "COMPLETED", "FAILED", "REQUEUED")
MAX_WORKERS = 100
MAX_JOBS = 50


def new_id() -> str:
    return uuid.uuid4().hex


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_ok(stored_hash: str, token: str) -> bool:
    if not token or not stored_hash:
        return False
    return hmac.compare_digest(stored_hash, hash_token(token))


def iso(value) -> str | None:
    if value is None:
        return None
    return value.isoformat(timespec="milliseconds") + "Z"


def clean_name(name: str, fallback: str, limit: int = 40) -> str:
    cleaned = "".join(ch for ch in name.strip() if ch.isprintable())
    cleaned = " ".join(cleaned.split())[:limit].strip()
    return cleaned or fallback


def join_url(session_id: str, token: str) -> str:
    host = host_for_url(lan_ip())
    return f"http://{host}:{frontend_port()}/join/{session_id}?token={quote(token, safe='')}"


def settings_row(db: DB) -> models.Settings:
    row = db.get(models.Settings, 1)
    if row is None:
        row = models.Settings(id=1)
        db.add(row)
        db.flush()
    return row


def log_event(db: DB, session_id: str, kind: str, message: str, level: str = "info") -> None:
    db.add(
        models.EventLog(
            session_id=session_id,
            level=level,
            kind=kind,
            message=message[:300],
            created_at=clock.now(),
        )
    )


def add_telemetry(db: DB, worker: models.Worker, note: str) -> None:
    db.add(
        models.WorkerTelemetry(
            worker_id=worker.id,
            hardware_concurrency=worker.hardware_concurrency,
            device_memory_gb=worker.device_memory_gb,
            benchmark_ms=worker.benchmark_ms,
            last_task_ms=worker.last_task_ms,
            user_agent=worker.user_agent,
            browser=worker.browser,
            device_type=worker.device_type,
            note=note[:40],
            recorded_at=clock.now(),
        )
    )


def worker_status(worker: models.Worker) -> str:
    if worker.left_at is not None:
        return "left"
    if not worker.connected:
        return "offline"
    if worker.paused:
        return "paused"
    return "online"


def require_master(db: DB, session_id: str, token: str | None) -> models.Session:
    session = db.get(models.Session, session_id)
    if session is None or not token_ok(session.master_token_hash, token or ""):
        raise HTTPException(status_code=401, detail="invalid master token")
    return session


def require_worker(db: DB, worker_id: str, token: str | None) -> models.Worker:
    worker = db.get(models.Worker, worker_id)
    if worker is None or not token_ok(worker.worker_token_hash, token or ""):
        raise HTTPException(status_code=401, detail="invalid worker token")
    if worker.left_at is not None:
        raise HTTPException(status_code=409, detail="worker has left the session")
    return worker


def _session_or_404(db: DB, session_id: str) -> models.Session:
    session = db.get(models.Session, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    return session


def _check_join(session: models.Session, token: str | None) -> None:
    if not token_ok(session.join_token_hash, token or ""):
        raise HTTPException(status_code=401, detail="invalid or expired join link")
    if session.join_token_expires_at < clock.now():
        raise HTTPException(status_code=401, detail="invalid or expired join link")
    if session.status == "stopped":
        raise HTTPException(status_code=409, detail="session is stopped")


def apply_caps(worker: models.Worker, body) -> None:
    if body.hardware_concurrency is not None:
        worker.hardware_concurrency = body.hardware_concurrency
    if body.device_memory_gb is not None:
        worker.device_memory_gb = body.device_memory_gb
    if body.benchmark_ms is not None:
        worker.benchmark_ms = body.benchmark_ms
    if body.last_task_ms is not None:
        worker.last_task_ms = body.last_task_ms
    if body.user_agent is not None:
        worker.user_agent = body.user_agent
    if body.browser is not None:
        worker.browser = body.browser
    if body.device_type is not None:
        worker.device_type = body.device_type


def touch(worker: models.Worker, current) -> bool:
    reconnected = not worker.connected
    worker.last_seen_at = current
    worker.missed_heartbeats = 0
    worker.connected = True
    return reconnected


def task_counts(db: DB, session_id: str) -> dict[str, int]:
    counts = {status: 0 for status in TASK_STATUSES}
    rows = db.execute(
        select(models.Task.status, func.count())
        .join(models.Job, models.Job.id == models.Task.job_id)
        .where(models.Job.session_id == session_id)
        .group_by(models.Task.status)
    ).all()
    for status, count in rows:
        counts[str(status)] = int(count)
    return counts


def session_out(db: DB, session: models.Session) -> dict:
    workers = db.scalars(
        select(models.Worker).where(models.Worker.session_id == session.id)
    ).all()
    available = paused = offline = left = 0
    for worker in workers:
        status = worker_status(worker)
        if status == "online":
            available += 1
        elif status == "paused":
            paused += 1
        elif status == "offline":
            offline += 1
        else:
            left += 1
    job_count = db.scalar(
        select(func.count()).select_from(models.Job).where(models.Job.session_id == session.id)
    )
    return {
        "id": session.id,
        "name": session.name,
        "description": session.description or "",
        "status": session.status,
        "created_at": iso(session.created_at),
        "started_at": iso(session.started_at),
        "stopped_at": iso(session.stopped_at),
        "join_token_expires_at": iso(session.join_token_expires_at),
        "connected_workers": available + paused,
        "available_workers": available,
        "paused_workers": paused,
        "offline_workers": offline,
        "left_workers": left,
        "job_count": int(job_count or 0),
        "task_counts": task_counts(db, session.id),
    }


def worker_out(worker: models.Worker) -> dict:
    return {
        "id": worker.id,
        "session_id": worker.session_id,
        "display_name": worker.display_name,
        "status": worker_status(worker),
        "socket_connected": hub.worker_connected(worker.id) and worker.left_at is None,
        "paused": worker.paused,
        "missed_heartbeats": worker.missed_heartbeats,
        "last_seen_at": iso(worker.last_seen_at),
        "joined_at": iso(worker.joined_at),
        "left_at": iso(worker.left_at),
        "browser": worker.browser,
        "device_type": worker.device_type,
        "user_agent": worker.user_agent,
        "hardware_concurrency": worker.hardware_concurrency,
        "device_memory_gb": worker.device_memory_gb,
        "benchmark_ms": worker.benchmark_ms,
        "last_task_ms": worker.last_task_ms,
    }


def settings_out(row: models.Settings) -> dict:
    return {
        "heartbeat_interval_s": row.heartbeat_interval_s,
        "heartbeat_timeout_s": row.heartbeat_timeout_s,
        "lease_s": row.lease_s,
        "join_token_ttl_hours": row.join_token_ttl_hours,
        "max_chunk": row.max_chunk,
        "max_tasks_per_job": row.max_tasks_per_job,
        "benchmark_iters": row.benchmark_iters,
        "max_inflight": row.max_inflight,
    }


def attempts_for(db: DB, task_ids: list[str]) -> dict[str, list[models.TaskAttempt]]:
    if not task_ids:
        return {}
    rows = db.scalars(
        select(models.TaskAttempt)
        .where(models.TaskAttempt.task_id.in_(task_ids))
        .order_by(models.TaskAttempt.attempt_number)
    ).all()
    grouped: dict[str, list[models.TaskAttempt]] = {}
    for row in rows:
        grouped.setdefault(row.task_id, []).append(row)
    return grouped


def results_for(db: DB, attempt_ids: list[str]) -> dict[str, models.TaskResult]:
    if not attempt_ids:
        return {}
    rows = db.scalars(
        select(models.TaskResult).where(models.TaskResult.attempt_id.in_(attempt_ids))
    ).all()
    return {row.attempt_id: row for row in rows}


def attempt_out(attempt: models.TaskAttempt, result: models.TaskResult | None) -> dict:
    return {
        "id": attempt.id,
        "worker_id": attempt.worker_id,
        "attempt_number": attempt.attempt_number,
        "status": attempt.status,
        "started_at": iso(attempt.started_at),
        "finished_at": iso(attempt.finished_at),
        "result_valid": None if result is None else result.valid,
        "result_value": None if result is None else result.value,
        "elapsed_ms": None if result is None else result.elapsed_ms,
        "reason": None if result is None else result.reason,
    }


def task_out(db: DB, task: models.Task, attempts: list[models.TaskAttempt] | None = None) -> dict:
    if attempts is None:
        attempts = attempts_for(db, [task.id]).get(task.id, [])
    result_map = results_for(db, [item.id for item in attempts])
    return {
        "id": task.id,
        "job_id": task.job_id,
        "status": task.status,
        "assigned_worker_id": task.assigned_worker_id,
        "attempt_number": task.attempt_number,
        "lease_expires_at": iso(task.lease_expires_at),
        "start_unit": task.start_unit,
        "end_unit": task.end_unit,
        "created_at": iso(task.created_at),
        "started_at": iso(task.started_at),
        "completed_at": iso(task.completed_at),
        "result_id": task.result_id,
        "attempts": [attempt_out(item, result_map.get(item.id)) for item in attempts],
    }


def job_out(db: DB, job: models.Job) -> dict:
    statuses = db.execute(
        select(models.Task.status, func.count())
        .where(models.Task.job_id == job.id)
        .group_by(models.Task.status)
    ).all()
    counts = {str(status): int(count) for status, count in statuses}
    total = sum(counts.values())
    assembled = json.loads(job.assembled_json) if job.assembled_json else None
    return {
        "id": job.id,
        "session_id": job.session_id,
        "name": job.name,
        "kind": job.kind,
        "status": job.status,
        "total_units": job.total_units,
        "chunk_size": job.chunk_size,
        "seed": job.seed,
        "params": json.loads(job.params_json) if job.params_json else None,
        "task_count": total,
        "completed_tasks": counts.get("COMPLETED", 0),
        "failed_tasks": counts.get("FAILED", 0),
        "created_at": iso(job.created_at),
        "completed_at": iso(job.completed_at),
        "assembled": assembled,
    }


def event_out(row: models.EventLog) -> dict:
    return {
        "id": row.id,
        "level": row.level,
        "kind": row.kind,
        "message": row.message,
        "created_at": iso(row.created_at),
    }


def create_session(db: DB, name: str, description: str = "") -> dict:
    with lock:
        current = clock.now()
        prefs = settings_row(db)
        session_id = new_id()
        master_token = new_token()
        join_token = new_token()
        session = models.Session(
            id=session_id,
            name=clean_name(name, "ComputeLink session", 60),
            description=clean_name(description, "", 160),
            status="created",
            join_token_hash=hash_token(join_token),
            join_token_expires_at=current + timedelta(hours=prefs.join_token_ttl_hours),
            master_token_hash=hash_token(master_token),
            created_at=current,
        )
        db.add(session)
        log_event(db, session_id, "session.created", f"Session {session.name} created")
        db.commit()
        url = join_url(session_id, join_token)
        publish(session_id, "session")
        return {
            "session": session_out(db, session),
            "master_token": master_token,
            "join_url": url,
            "lan_ip": lan_ip(),
            "join_token_expires_at": iso(session.join_token_expires_at),
        }


def get_session(db: DB, session_id: str, master_token: str | None) -> dict:
    session = require_master(db, session_id, master_token)
    return session_out(db, session)


def set_session_status(db: DB, session_id: str, master_token: str | None, active: bool) -> dict:
    with lock:
        session = require_master(db, session_id, master_token)
        current = clock.now()
        if active:
            if session.status != "active":
                session.status = "active"
                if session.started_at is None:
                    session.started_at = current
                session.stopped_at = None
                log_event(db, session.id, "session.started", "Session started")
        elif session.status != "stopped":
            session.status = "stopped"
            session.stopped_at = current
            log_event(db, session.id, "session.stopped", "Session stopped")
        db.commit()
        publish(session.id, "session")
        return session_out(db, session)


def rotate_join_link(db: DB, session_id: str, master_token: str | None) -> dict:
    with lock:
        session = require_master(db, session_id, master_token)
        if session.status == "stopped":
            raise HTTPException(status_code=409, detail="session is stopped")
        prefs = settings_row(db)
        join_token = new_token()
        session.join_token_hash = hash_token(join_token)
        session.join_token_expires_at = clock.now() + timedelta(hours=prefs.join_token_ttl_hours)
        log_event(db, session.id, "session.join_rotated", "Join link rotated")
        db.commit()
        publish(session.id, "session")
        return {
            "join_url": join_url(session.id, join_token),
            "lan_ip": lan_ip(),
            "join_token_expires_at": iso(session.join_token_expires_at),
        }


def join_info(db: DB, session_id: str, token: str | None) -> dict:
    session = _session_or_404(db, session_id)
    try:
        _check_join(session, token)
    except HTTPException:
        if session.status != "stopped":
            log_event(db, session.id, "session.join_rejected", "Rejected a join attempt", "warn")
            db.commit()
        raise
    connected = 0
    for worker in db.scalars(select(models.Worker).where(models.Worker.session_id == session.id)):
        if worker_status(worker) in {"online", "paused"}:
            connected += 1
    return {
        "session_id": session.id,
        "name": session.name,
        "status": session.status,
        "work_description": WORK_DESCRIPTION,
        "consent": CONSENT_TEXT,
        "connected_workers": connected,
        "join_token_expires_at": iso(session.join_token_expires_at),
    }


def _capability_phrase(worker: models.Worker) -> str:
    parts: list[str] = []
    if worker.hardware_concurrency is not None:
        parts.append(f"{worker.hardware_concurrency} logical processors reported")
    if worker.device_memory_gb is not None:
        parts.append(f"device memory hint {worker.device_memory_gb:g} GB")
    if worker.browser:
        parts.append(worker.browser)
    if not parts:
        return ""
    return " (" + ", ".join(parts) + ")"


def join_session(db: DB, session_id: str, body) -> dict:
    with lock:
        session = _session_or_404(db, session_id)
        _check_join(session, body.token)
        count = db.scalar(
            select(func.count()).select_from(models.Worker).where(models.Worker.session_id == session.id)
        )
        if int(count or 0) >= MAX_WORKERS:
            raise HTTPException(status_code=400, detail="session worker limit reached")
        current = clock.now()
        prefs = settings_row(db)
        worker_id = new_id()
        worker_token = new_token()
        worker = models.Worker(
            id=worker_id,
            session_id=session.id,
            display_name=clean_name(body.display_name, f"Worker {worker_id[:4]}"),
            paused=False,
            connected=True,
            worker_token_hash=hash_token(worker_token),
            last_seen_at=current,
            missed_heartbeats=0,
            joined_at=current,
            user_agent=(body.user_agent or "")[:300],
            browser=(body.browser or "")[:40],
            device_type=body.device_type or "unknown",
            hardware_concurrency=body.hardware_concurrency,
            device_memory_gb=body.device_memory_gb,
        )
        db.add(worker)
        add_telemetry(db, worker, "join")
        log_event(
            db,
            session.id,
            "worker.joined",
            f"{worker.display_name} joined{_capability_phrase(worker)}",
        )
        db.commit()
        publish(session.id, "workers")
        return {
            "worker_id": worker.id,
            "worker_token": worker_token,
            "display_name": worker.display_name,
            "session_status": session.status,
            "heartbeat_interval_s": prefs.heartbeat_interval_s,
            "benchmark_iters": prefs.benchmark_iters,
        }


def list_workers(db: DB, session_id: str, master_token: str | None) -> list[dict]:
    require_master(db, session_id, master_token)
    workers = db.scalars(
        select(models.Worker)
        .where(models.Worker.session_id == session_id)
        .order_by(models.Worker.joined_at)
    ).all()
    return [worker_out(worker) for worker in workers]


def heartbeat(db: DB, worker_id: str, token: str | None) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        session = _session_or_404(db, worker.session_id)
        prefs = settings_row(db)
        current = clock.now()
        reconnected = touch(worker, current)
        if reconnected:
            log_event(db, session.id, "worker.online", f"{worker.display_name} heartbeat resumed")
        db.commit()
        if reconnected:
            publish(session.id, "workers")
        return {
            "ok": True,
            "status": worker_status(worker),
            "missed_heartbeats": worker.missed_heartbeats,
            "heartbeat_interval_s": prefs.heartbeat_interval_s,
            "session_status": session.status,
            "server_time": iso(current),
            "max_inflight": prefs.max_inflight,
            "completed_tasks": _completed_count(db, worker.id),
        }


def update_capabilities(db: DB, worker_id: str, token: str | None, body) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        apply_caps(worker, body)
        touch(worker, clock.now())
        note = "benchmark" if body.benchmark_ms is not None else "capabilities"
        add_telemetry(db, worker, note)
        if body.benchmark_ms is not None:
            log_event(
                db,
                worker.session_id,
                "worker.benchmark",
                f"{worker.display_name} benchmark finished in {body.benchmark_ms:.0f} ms",
            )
        db.commit()
        publish(worker.session_id, "workers")
        return worker_out(worker)


def pause_worker(db: DB, worker_id: str, token: str | None) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        current = clock.now()
        touch(worker, current)
        if not worker.paused:
            worker.paused = True
            log_event(db, worker.session_id, "worker.paused", f"{worker.display_name} paused computing")
        _release_worker_tasks(db, worker, current, "worker paused")
        db.commit()
        publish(worker.session_id, "all")
        return worker_out(worker)


def resume_worker(db: DB, worker_id: str, token: str | None) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        current = clock.now()
        touch(worker, current)
        if worker.paused:
            worker.paused = False
            log_event(db, worker.session_id, "worker.resumed", f"{worker.display_name} resumed computing")
        db.commit()
        publish(worker.session_id, "workers")
        return worker_out(worker)


def leave_worker(db: DB, worker_id: str, token: str | None) -> dict:
    with lock:
        worker = db.get(models.Worker, worker_id)
        if worker is None or not token_ok(worker.worker_token_hash, token or ""):
            raise HTTPException(status_code=401, detail="invalid worker token")
        current = clock.now()
        if worker.left_at is None:
            worker.left_at = current
            worker.paused = True
            worker.connected = False
            _release_worker_tasks(db, worker, current, "worker left")
            log_event(db, worker.session_id, "worker.left", f"{worker.display_name} left the session")
            db.commit()
            publish(worker.session_id, "all")
        return worker_out(worker)


def update_settings(db: DB, session_id: str, master_token: str | None, body) -> dict:
    with lock:
        require_master(db, session_id, master_token)
        row = settings_row(db)
        row.heartbeat_interval_s = body.heartbeat_interval_s
        row.heartbeat_timeout_s = body.heartbeat_timeout_s
        row.lease_s = body.lease_s
        row.join_token_ttl_hours = body.join_token_ttl_hours
        row.max_chunk = body.max_chunk
        row.max_tasks_per_job = body.max_tasks_per_job
        row.benchmark_iters = body.benchmark_iters
        row.max_inflight = body.max_inflight
        log_event(db, session_id, "settings.updated", "Coordinator settings updated")
        db.commit()
        publish(session_id, "session")
        return settings_out(row)


def iter_ranges(total: int, chunk: int) -> list[tuple[int, int]]:
    ranges: list[tuple[int, int]] = []
    cursor = 0
    while cursor < total:
        ranges.append((cursor, min(total, cursor + chunk)))
        cursor += chunk
    return ranges


def _task_row(job_id: str, start: int, end: int, current) -> models.Task:
    return models.Task(
        id=new_id(),
        job_id=job_id,
        status="PENDING",
        attempt_number=0,
        start_unit=start,
        end_unit=end,
        created_at=current,
    )


def create_job(db: DB, session_id: str, master_token: str | None, body) -> dict:
    with lock:
        session = require_master(db, session_id, master_token)
        if session.status == "stopped":
            raise HTTPException(status_code=409, detail="session is stopped")
        prefs = settings_row(db)
        job_count = db.scalar(
            select(func.count()).select_from(models.Job).where(models.Job.session_id == session.id)
        )
        if int(job_count or 0) >= MAX_JOBS:
            raise HTTPException(status_code=400, detail="session job limit reached")
        current = clock.now()
        if body.kind == "mandelbrot":
            cols, rows = choose_grid(body.width, body.height, body.tiles, prefs.max_tasks_per_job)
            count = cols * rows
            for index in range(count):
                x0, y0, x1, y1 = tile_rect(index, cols, rows, body.width, body.height)
                if (x1 - x0) * (y1 - y0) > MAX_TILE_PIXELS:
                    raise HTTPException(
                        status_code=400,
                        detail="a tile would be too large to verify; increase the tile count or reduce the image",
                    )
            params = {
                "width": body.width,
                "height": body.height,
                "max_iter": body.max_iter,
                "zoom": body.zoom or 1,
                "cols": cols,
                "rows": rows,
                "quality": body.quality or "standard",
            }
            job = models.Job(
                id=new_id(),
                session_id=session.id,
                name=clean_name(body.name, "Mandelbrot", 60),
                kind="mandelbrot",
                status="queued",
                total_units=body.width * body.height,
                chunk_size=1,
                seed=body.max_iter,
                params_json=json.dumps(params),
                created_at=current,
            )
            db.add(job)
            db.flush()
            for index in range(count):
                db.add(_task_row(job.id, index, index + 1, current))
            log_event(db, session.id, "job.created", f"Job {job.name} created with {count} tiles")
        else:
            if body.chunk_size > prefs.max_chunk:
                raise HTTPException(
                    status_code=400,
                    detail=f"chunk size exceeds the limit of {prefs.max_chunk}",
                )
            ranges = iter_ranges(body.total_units, body.chunk_size)
            if len(ranges) > prefs.max_tasks_per_job:
                raise HTTPException(
                    status_code=400,
                    detail=f"job would create {len(ranges)} tasks; limit is {prefs.max_tasks_per_job}",
                )
            job = models.Job(
                id=new_id(),
                session_id=session.id,
                name=clean_name(body.name, "Hash chain", 60),
                kind="hash_chain",
                status="queued",
                total_units=body.total_units,
                chunk_size=body.chunk_size,
                seed=secrets.randbits(32),
                created_at=current,
            )
            db.add(job)
            db.flush()
            for start, end in ranges:
                db.add(_task_row(job.id, start, end, current))
            log_event(db, session.id, "job.created", f"Job {job.name} created with {len(ranges)} tasks")
        db.commit()
        publish(session.id, "jobs")
        return job_out(db, job)


def list_jobs(db: DB, session_id: str, master_token: str | None) -> list[dict]:
    require_master(db, session_id, master_token)
    jobs = db.scalars(
        select(models.Job)
        .where(models.Job.session_id == session_id)
        .order_by(models.Job.created_at.desc())
    ).all()
    return [job_out(db, job) for job in jobs]


def get_job(db: DB, job_id: str, master_token: str | None) -> dict:
    job = db.get(models.Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    require_master(db, job.session_id, master_token)
    return job_out(db, job)


def list_tasks(db: DB, session_id: str, master_token: str | None) -> list[dict]:
    require_master(db, session_id, master_token)
    tasks = db.scalars(
        select(models.Task)
        .join(models.Job, models.Job.id == models.Task.job_id)
        .where(models.Job.session_id == session_id)
        .order_by(models.Task.created_at, models.Task.start_unit)
    ).all()
    grouped = attempts_for(db, [task.id for task in tasks])
    return [task_out(db, task, grouped.get(task.id, [])) for task in tasks]


def get_task(db: DB, task_id: str, master_token: str | None) -> dict:
    task = db.get(models.Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="task not found")
    job = db.get(models.Job, task.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    require_master(db, job.session_id, master_token)
    return task_out(db, task)


def list_events(db: DB, session_id: str, master_token: str | None) -> list[dict]:
    require_master(db, session_id, master_token)
    rows = db.scalars(
        select(models.EventLog)
        .where(models.EventLog.session_id == session_id)
        .order_by(models.EventLog.id.desc())
        .limit(200)
    ).all()
    return [event_out(row) for row in rows]


def _job_for_task(db: DB, task: models.Task) -> models.Job:
    job = db.get(models.Job, task.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    return job


def _latest_attempt(db: DB, task: models.Task) -> models.TaskAttempt | None:
    return db.scalar(
        select(models.TaskAttempt).where(
            models.TaskAttempt.task_id == task.id,
            models.TaskAttempt.attempt_number == task.attempt_number,
        )
    )


def _expire_task(db: DB, task: models.Task, current, reason: str) -> None:
    attempt = _latest_attempt(db, task)
    if attempt is not None and attempt.status in {"assigned", "running"}:
        attempt.status = "expired"
        attempt.finished_at = current
    limited = task.attempt_number >= MAX_ATTEMPTS
    task.status = "FAILED" if limited else "REQUEUED"
    task.assigned_worker_id = None
    task.lease_token = None
    task.lease_expires_at = None
    task.started_at = None
    job = db.get(models.Job, task.job_id)
    session_id = job.session_id if job is not None else ""
    if session_id:
        if "lease expired" in reason:
            log_event(db, session_id, "lease.expired", f"Lease expired for task {task.id[:8]}", "warn")
        if limited:
            log_event(
                db,
                session_id,
                "task.failed",
                f"Task {task.id[:8]} reached the retry limit ({reason})",
                "warn",
            )
        else:
            log_event(
                db,
                session_id,
                "task.requeued",
                f"Task {task.id[:8]} requeued ({reason})",
                "warn",
            )


def _release_worker_tasks(db: DB, worker: models.Worker, current, reason: str) -> None:
    tasks = db.scalars(
        select(models.Task).where(
            models.Task.assigned_worker_id == worker.id,
            models.Task.status.in_(("ASSIGNED", "RUNNING")),
        )
    ).all()
    for task in tasks:
        _expire_task(db, task, current, reason)
        _refresh_job(db, _job_for_task(db, task))


def _assign(db: DB, task: models.Task, worker: models.Worker, prefs: models.Settings, current) -> models.TaskAttempt:
    task.attempt_number += 1
    lease = new_token(18)
    attempt = models.TaskAttempt(
        id=new_id(),
        task_id=task.id,
        worker_id=worker.id,
        attempt_number=task.attempt_number,
        lease_token=lease,
        status="assigned",
        started_at=current,
    )
    db.add(attempt)
    task.status = "ASSIGNED"
    task.assigned_worker_id = worker.id
    task.lease_token = lease
    task.lease_expires_at = current + timedelta(seconds=prefs.lease_s)
    task.started_at = current
    task.completed_at = None
    task.result_id = None
    return attempt


def _claim_payload(task: models.Task, attempt: models.TaskAttempt, job: models.Job) -> dict:
    payload = {
        "task_id": task.id,
        "job_id": job.id,
        "attempt_id": attempt.id,
        "attempt_number": attempt.attempt_number,
        "lease_token": attempt.lease_token,
        "lease_expires_at": iso(task.lease_expires_at),
        "kind": job.kind,
        "start": task.start_unit,
        "end": task.end_unit,
        "seed": job.seed,
    }
    if job.kind == "mandelbrot" and job.params_json:
        params = json.loads(job.params_json)
        x0, y0, x1, y1 = tile_rect(
            task.start_unit, int(params["cols"]), int(params["rows"]), int(params["width"]), int(params["height"])
        )
        payload.update(
            {
                "width": params["width"],
                "height": params["height"],
                "max_iter": params["max_iter"],
                "cols": params["cols"],
                "rows": params["rows"],
                "zoom": int(params.get("zoom", 1)),
                "tile": task.start_unit,
                "x0": x0,
                "y0": y0,
                "x1": x1,
                "y1": y1,
            }
        )
    return payload


def claim_task(db: DB, session_id: str, worker_id: str, token: str | None) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        if worker.session_id != session_id:
            raise HTTPException(status_code=401, detail="invalid worker token")
        session = _session_or_404(db, session_id)
        if session.status != "active":
            raise HTTPException(status_code=409, detail="session is not active")
        if worker.paused:
            raise HTTPException(status_code=409, detail="worker is paused")
        prefs = settings_row(db)
        current = clock.now()
        reconnected = touch(worker, current)
        if reconnected:
            log_event(db, session.id, "worker.online", f"{worker.display_name} heartbeat resumed")
        live = db.scalars(
            select(models.Task).where(
                models.Task.assigned_worker_id == worker.id,
                models.Task.status.in_(("ASSIGNED", "RUNNING")),
            )
        ).all()
        for existing in live:
            if (
                existing.lease_expires_at is None
                or existing.lease_expires_at < current
                or not existing.lease_token
            ):
                _expire_task(db, existing, current, "lease expired")
                _refresh_job(db, _job_for_task(db, existing))
        held = db.scalar(
            select(func.count())
            .select_from(models.Task)
            .where(
                models.Task.assigned_worker_id == worker.id,
                models.Task.status.in_(("ASSIGNED", "RUNNING")),
            )
        )
        if int(held or 0) >= max(1, prefs.max_inflight):
            db.commit()
            if reconnected:
                publish(session.id, "workers")
            return {"task": None}
        task = db.scalar(
            select(models.Task)
            .join(models.Job, models.Job.id == models.Task.job_id)
            .where(
                models.Job.session_id == session.id,
                models.Task.status.in_(("PENDING", "REQUEUED")),
            )
            .order_by(models.Task.created_at, models.Task.start_unit)
        )
        if task is None:
            db.commit()
            if reconnected:
                publish(session.id, "workers")
            return {"task": None}
        job = _job_for_task(db, task)
        attempt = _assign(db, task, worker, prefs, current)
        if job.status == "queued":
            job.status = "running"
        again = task.attempt_number > 1
        log_event(
            db,
            session.id,
            "task.reassigned" if again else "task.assigned",
            f"Task {task.id[:8]} {'reassigned' if again else 'assigned'} to {worker.display_name}",
        )
        db.commit()
        publish(session.id, "tasks")
        return {"task": _claim_payload(task, attempt, job)}


def _live_attempt(db: DB, task: models.Task, worker: models.Worker, attempt_id: str, lease_token: str, current):
    attempt = db.get(models.TaskAttempt, attempt_id)
    if (
        attempt is None
        or attempt.task_id != task.id
        or attempt.worker_id != worker.id
        or attempt.lease_token != lease_token
        or task.lease_token != lease_token
        or attempt.attempt_number != task.attempt_number
    ):
        raise HTTPException(status_code=409, detail="stale attempt ignored")
    if task.status not in {"ASSIGNED", "RUNNING"}:
        raise HTTPException(status_code=409, detail="task is not open for this attempt")
    if task.lease_expires_at is None or task.lease_expires_at < current:
        _expire_task(db, task, current, "lease expired")
        _refresh_job(db, _job_for_task(db, task))
        db.commit()
        publish(worker.session_id, "tasks")
        raise HTTPException(status_code=409, detail="lease expired; task requeued")
    return attempt


def report_progress(db: DB, task_id: str, worker_id: str, token: str | None, body) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        task = db.get(models.Task, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="task not found")
        current = clock.now()
        attempt = _live_attempt(db, task, worker, body.attempt_id, body.lease_token, current)
        prefs = settings_row(db)
        became_running = False
        if task.status == "ASSIGNED":
            task.status = "RUNNING"
            attempt.status = "running"
            became_running = True
            log_event(
                db,
                worker.session_id,
                "task.running",
                f"Task {task.id[:8]} running on {worker.display_name}",
            )
        task.lease_expires_at = current + timedelta(seconds=prefs.lease_s)
        touch(worker, current)
        db.commit()
        if became_running:
            publish(worker.session_id, "tasks")
        return {"ok": True, "status": task.status, "lease_expires_at": iso(task.lease_expires_at)}


def _refresh_job(db: DB, job: models.Job) -> None:
    tasks = db.scalars(
        select(models.Task).where(models.Task.job_id == job.id).order_by(models.Task.start_unit)
    ).all()
    if not tasks:
        return
    statuses = [task.status for task in tasks]
    previous = job.status
    if all(status == "COMPLETED" for status in statuses):
        if job.kind == "mandelbrot":
            params = json.loads(job.params_json or "{}")
            for task in tasks:
                result = db.get(models.TaskResult, task.result_id) if task.result_id else None
                if result is None or not result.valid or not result.payload:
                    raise HTTPException(status_code=500, detail="completed task is missing a valid result")
            job.assembled_json = json.dumps(
                {
                    "kind": "mandelbrot",
                    "width": params["width"],
                    "height": params["height"],
                    "max_iter": params["max_iter"],
                    "zoom": params.get("zoom", 1),
                    "cols": params["cols"],
                    "rows": params["rows"],
                }
            )
        else:
            chunks = []
            for task in tasks:
                result = db.get(models.TaskResult, task.result_id) if task.result_id else None
                if result is None or not result.valid:
                    raise HTTPException(status_code=500, detail="completed task is missing a valid result")
                chunks.append({"start": task.start_unit, "end": task.end_unit, "value": result.value})
            job.assembled_json = json.dumps({"kind": job.kind, "chunks": chunks})
        job.status = "completed"
        if job.completed_at is None:
            job.completed_at = clock.now()
        if previous != "completed":
            log_event(db, job.session_id, "job.completed", f"Job {job.name} completed")
        return
    job.completed_at = None
    job.assembled_json = None
    if any(status == "FAILED" for status in statuses) and all(
        status in {"COMPLETED", "FAILED"} for status in statuses
    ):
        job.status = "needs_attention"
    elif any(status != "PENDING" for status in statuses):
        job.status = "running"
    else:
        job.status = "queued"


def submit_result(db: DB, task_id: str, worker_id: str, token: str | None, body) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        task = db.get(models.Task, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="task not found")
        current = clock.now()
        attempt = _live_attempt(db, task, worker, body.attempt_id, body.lease_token, current)
        job = _job_for_task(db, task)
        payload_text = None
        if job.kind == "hash_chain":
            expected = hash_chain(task.start_unit, task.end_unit, job.seed)
            valid = body.value == expected
            reason = "" if valid else "result did not match the hash chain"
        elif job.kind == "mandelbrot":
            params = json.loads(job.params_json or "{}")
            cols = int(params["cols"])
            rows = int(params["rows"])
            width = int(params["width"])
            height = int(params["height"])
            max_iter = int(params["max_iter"])
            zoom = int(params.get("zoom", 1))
            raw = _decode_pixels(getattr(body, "pixels", None))
            x0, y0, x1, y1 = tile_rect(task.start_unit, cols, rows, width, height)
            valid = False
            reason = "tile pixels are missing or the wrong size"
            if raw is not None and len(raw) == (x1 - x0) * (y1 - y0):
                if fold_bytes(raw) != body.value:
                    reason = "checksum does not match the tile pixels"
                elif not spot_ok(raw, task.start_unit, cols, rows, width, height, max_iter, zoom):
                    reason = "sampled pixels do not match the Mandelbrot tile"
                else:
                    valid = True
                    reason = ""
                    payload_text = base64.b64encode(raw).decode()
        else:
            raise HTTPException(status_code=400, detail="unsupported job kind")
        result = models.TaskResult(
            id=new_id(),
            task_id=task.id,
            attempt_id=attempt.id,
            value=body.value,
            elapsed_ms=body.elapsed_ms,
            valid=valid,
            reason=reason,
            payload=payload_text,
            created_at=current,
        )
        db.add(result)
        attempt.finished_at = current
        worker.last_task_ms = body.elapsed_ms
        touch(worker, current)
        add_telemetry(db, worker, "task" if valid else "rejected")
        if valid:
            attempt.status = "completed"
            task.status = "COMPLETED"
            task.completed_at = current
            task.result_id = result.id
            task.lease_token = None
            task.lease_expires_at = None
            log_event(db, job.session_id, "task.completed", f"Task {task.id[:8]} completed")
        else:
            attempt.status = "rejected"
            task.status = "FAILED"
            task.lease_token = None
            task.lease_expires_at = None
            log_event(
                db,
                job.session_id,
                "task.failed",
                f"Task {task.id[:8]} rejected a result from {worker.display_name}",
                "warn",
            )
        _refresh_job(db, job)
        db.commit()
        publish(job.session_id, "all")
        return {
            "valid": valid,
            "status": task.status,
            "task_id": task.id,
            "reason": reason,
        }


def release_task(db: DB, task_id: str, worker_id: str, token: str | None, body) -> dict:
    with lock:
        worker = require_worker(db, worker_id, token)
        task = db.get(models.Task, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="task not found")
        current = clock.now()
        attempt = db.get(models.TaskAttempt, body.attempt_id)
        if (
            attempt is None
            or attempt.task_id != task.id
            or attempt.worker_id != worker.id
            or attempt.lease_token != body.lease_token
            or task.lease_token != body.lease_token
        ):
            raise HTTPException(status_code=409, detail="stale attempt ignored")
        if task.status not in {"ASSIGNED", "RUNNING"}:
            raise HTTPException(status_code=409, detail="task is not held by this attempt")
        _expire_task(db, task, current, "worker released the task")
        _refresh_job(db, _job_for_task(db, task))
        db.commit()
        publish(worker.session_id, "tasks")
        return {"ok": True, "status": task.status}


def requeue_task(db: DB, task_id: str, master_token: str | None) -> dict:
    with lock:
        task = db.get(models.Task, task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="task not found")
        job = _job_for_task(db, task)
        require_master(db, job.session_id, master_token)
        if task.status == "COMPLETED":
            raise HTTPException(status_code=409, detail="completed tasks stay completed")
        if task.status in {"PENDING", "REQUEUED"}:
            return task_out(db, task)
        current = clock.now()
        if task.status in {"ASSIGNED", "RUNNING"}:
            _expire_task(db, task, current, "master requeued the task")
        elif task.status == "FAILED":
            task.status = "REQUEUED"
            task.assigned_worker_id = None
            task.lease_token = None
            task.lease_expires_at = None
            task.started_at = None
            task.completed_at = None
            task.result_id = None
            log_event(db, job.session_id, "task.requeued", f"Task {task.id[:8]} requeued by the master")
        else:
            raise HTTPException(status_code=409, detail="task cannot be requeued")
        _refresh_job(db, job)
        db.commit()
        publish(job.session_id, "tasks")
        return task_out(db, task)


def sweep_once() -> dict:
    from .database import SessionLocal

    changed: set[str] = set()
    workers_offline = 0
    tasks_requeued = 0
    with lock:
        db = SessionLocal()
        try:
            prefs = settings_row(db)
            current = clock.now()
            interval = max(prefs.heartbeat_interval_s, 0.001)
            workers = db.scalars(select(models.Worker).where(models.Worker.left_at.is_(None))).all()
            for worker in workers:
                gap = (current - worker.last_seen_at).total_seconds()
                missed = int(gap // interval)
                if worker.connected and gap > prefs.heartbeat_timeout_s:
                    worker.connected = False
                    worker.missed_heartbeats = missed
                    log_event(
                        db,
                        worker.session_id,
                        "worker.offline",
                        f"Worker disconnected: {worker.display_name} missed the heartbeat timeout",
                        "warn",
                    )
                    changed.add(worker.session_id)
                    workers_offline += 1
                elif worker.missed_heartbeats != missed:
                    worker.missed_heartbeats = missed
            tasks = db.scalars(
                select(models.Task).where(
                    models.Task.status.in_(("ASSIGNED", "RUNNING")),
                    models.Task.lease_expires_at.is_not(None),
                    models.Task.lease_expires_at < current,
                )
            ).all()
            for task in tasks:
                job = db.get(models.Job, task.job_id)
                _expire_task(db, task, current, "lease expired")
                if job is not None:
                    _refresh_job(db, job)
                    changed.add(job.session_id)
                tasks_requeued += 1
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()
    for session_id in changed:
        publish(session_id, "all")
    return {
        "workers_marked_offline": workers_offline,
        "tasks_requeued": tasks_requeued,
        "sessions": sorted(changed),
    }


def recover(db: DB, session_id: str, master_token: str | None) -> dict:
    require_master(db, session_id, master_token)
    counts = sweep_once()
    return {
        "workers_marked_offline": counts["workers_marked_offline"],
        "tasks_requeued": counts["tasks_requeued"],
    }


def _completed_count(db: DB, worker_id: str) -> int:
    count = db.scalar(
        select(func.count())
        .select_from(models.TaskAttempt)
        .where(
            models.TaskAttempt.worker_id == worker_id,
            models.TaskAttempt.status == "completed",
        )
    )
    return int(count or 0)


def _decode_pixels(text: str | None) -> bytes | None:
    if not text:
        return None
    try:
        return base64.b64decode(text, validate=True)
    except Exception:
        return None


def job_tiles(db: DB, job_id: str, master_token: str | None) -> list[dict]:
    job = db.get(models.Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    require_master(db, job.session_id, master_token)
    if job.kind != "mandelbrot" or not job.params_json:
        return []
    params = json.loads(job.params_json)
    cols = int(params["cols"])
    rows = int(params["rows"])
    width = int(params["width"])
    height = int(params["height"])
    tasks = db.scalars(
        select(models.Task).where(models.Task.job_id == job.id).order_by(models.Task.start_unit)
    ).all()
    tiles = []
    for task in tasks:
        if task.status != "COMPLETED" or not task.result_id:
            continue
        result = db.get(models.TaskResult, task.result_id)
        if result is None or not result.valid or not result.payload:
            continue
        x0, y0, x1, y1 = tile_rect(task.start_unit, cols, rows, width, height)
        tiles.append(
            {
                "index": task.start_unit,
                "x0": x0,
                "y0": y0,
                "x1": x1,
                "y1": y1,
                "pixels": result.payload,
                "worker_id": task.assigned_worker_id,
            }
        )
    return tiles


def test_disconnect(db: DB, session_id: str, master_token: str | None, worker_id: str) -> dict:
    with lock:
        require_master(db, session_id, master_token)
        worker = db.get(models.Worker, worker_id)
        if worker is None or worker.session_id != session_id or worker.left_at is not None:
            raise HTTPException(status_code=404, detail="worker not found")
        current = clock.now()
        worker.connected = False
        _release_worker_tasks(db, worker, current, "test disconnect")
        log_event(
            db,
            session_id,
            "worker.disconnected",
            f"Test disconnect for {worker.display_name}. This is a test operation, not a hardware failure.",
            "warn",
        )
        db.commit()
        publish(session_id, "all")
        status = worker_status(worker)
    close_worker(worker_id)
    return {"ok": True, "worker_id": worker_id, "status": status}
