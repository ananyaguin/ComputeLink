import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session as DB
from starlette.requests import Request

from . import models
from .config import backend_port, frontend_port, lan_ip
from .database import Base, SessionLocal, engine, get_db
from .hub import bind_loop, hub
from .schemas import (
    CapabilityIn,
    DisconnectIn,
    JobCreate,
    JoinIn,
    ProgressIn,
    ReleaseIn,
    ResultIn,
    SessionCreate,
    SettingsIn,
)
from .services import (
    claim_task,
    create_job,
    create_session,
    get_job,
    get_session,
    job_tiles,
    get_task,
    heartbeat,
    join_info,
    join_session,
    leave_worker,
    list_events,
    list_jobs,
    list_tasks,
    list_workers,
    pause_worker,
    recover,
    release_task,
    report_progress,
    require_master,
    require_worker,
    requeue_task,
    resume_worker,
    rotate_join_link,
    set_session_status,
    settings_out,
    settings_row,
    submit_result,
    test_disconnect,
    sweep_once,
    update_capabilities,
    update_settings,
)

MAX_BODY = 65_536
RESULT_BODY = 400_000
log = logging.getLogger("swarm")

LAN_NOTE = (
    "Share the join URL that uses this LAN address. localhost only opens on the master computer. "
    "Other devices must be on the same Wi-Fi. Set SWARM_LAN_IP if the detected address is not your Wi-Fi interface. "
    "Allow incoming connections for Node if macOS asks."
)


def ensure_columns() -> None:
    # ponytail: ALTER for databases created before these columns. create_all does not migrate.
    with engine().begin() as conn:
        def names(table: str) -> set[str]:
            return {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})")}

        if "description" not in names("sessions"):
            conn.exec_driver_sql("ALTER TABLE sessions ADD COLUMN description VARCHAR(160) DEFAULT ''")
        if "params_json" not in names("jobs"):
            conn.exec_driver_sql("ALTER TABLE jobs ADD COLUMN params_json TEXT")
        if "payload" not in names("task_results"):
            conn.exec_driver_sql("ALTER TABLE task_results ADD COLUMN payload TEXT")
        if "max_inflight" not in names("settings"):
            conn.exec_driver_sql("ALTER TABLE settings ADD COLUMN max_inflight INTEGER DEFAULT 1")


def init_db() -> None:
    Base.metadata.create_all(bind=engine())
    ensure_columns()
    db = SessionLocal()
    try:
        if db.get(models.Settings, 1) is None:
            db.add(models.Settings(id=1))
            db.commit()
    finally:
        db.close()


async def sweep_loop(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(sweep_once)
        except Exception:
            log.exception("sweep failed")
        try:
            await asyncio.wait_for(stop.wait(), timeout=2)
        except TimeoutError:
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logging.basicConfig(level=logging.INFO)
    init_db()
    bind_loop(asyncio.get_running_loop())
    stop = asyncio.Event()
    sweeper = None
    if os.environ.get("SWARM_DISABLE_SWEEP") != "1":
        sweeper = asyncio.create_task(sweep_loop(stop))
    yield
    stop.set()
    if sweeper is not None:
        await sweeper


app = FastAPI(
    title="ComputeLink",
    version="1.0.0",
    summary="Coordinator for consented, browser-based distributed computing.",
    lifespan=lifespan,
)


@app.middleware("http")
async def limit_payload(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH"}:
        limit = RESULT_BODY if request.url.path.endswith("/result") else MAX_BODY
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > limit:
            return JSONResponse({"detail": "payload too large"}, status_code=413)
        size = 0
        chunks: list[bytes] = []
        async for chunk in request.stream():
            size += len(chunk)
            if size > limit:
                return JSONResponse({"detail": "payload too large"}, status_code=413)
            chunks.append(chunk)
        request._body = b"".join(chunks)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def socket_identity(session_id: str, raw: object) -> str | None:
    if not isinstance(raw, dict):
        raise HTTPException(status_code=401, detail="invalid socket auth")
    role = raw.get("role")
    db = SessionLocal()
    try:
        if role == "master":
            require_master(db, session_id, str(raw.get("master_token") or ""))
            return None
        if role == "worker":
            worker = require_worker(
                db,
                str(raw.get("worker_id") or ""),
                str(raw.get("worker_token") or ""),
            )
            if worker.session_id != session_id:
                raise HTTPException(status_code=401, detail="invalid worker token")
            return worker.id
        raise HTTPException(status_code=401, detail="unknown socket role")
    finally:
        db.close()


@app.get("/api/health", summary="Liveness check")
def health() -> dict:
    return {"ok": True}


@app.get("/api/config", summary="LAN address and ports used in join links")
def config() -> dict:
    return {
        "lan_ip": lan_ip(),
        "frontend_port": frontend_port(),
        "backend_port": backend_port(),
        "note": LAN_NOTE,
    }


@app.get("/api/settings", summary="Coordinator timing and task limits")
def read_settings(db: DB = Depends(get_db)) -> dict:
    return settings_out(settings_row(db))


@app.post("/api/sessions", summary="Create a master session and a one-time join link")
def post_session(body: SessionCreate, db: DB = Depends(get_db)) -> dict:
    return create_session(db, body.name, body.description)


@app.get("/api/sessions/{session_id}", summary="Fetch session details")
def read_session(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return get_session(db, session_id, x_master_token)


@app.post("/api/sessions/{session_id}/start", summary="Start distributing tasks")
def start_session(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return set_session_status(db, session_id, x_master_token, True)


@app.post("/api/sessions/{session_id}/stop", summary="Stop a session")
def stop_session(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return set_session_status(db, session_id, x_master_token, False)


@app.post("/api/sessions/{session_id}/join-token", summary="Rotate the expiring join link")
def post_join_token(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return rotate_join_link(db, session_id, x_master_token)


@app.get("/api/sessions/{session_id}/join-info", summary="Preview a session before consenting to join")
def read_join_info(
    session_id: str,
    x_join_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return join_info(db, session_id, x_join_token)


@app.post("/api/sessions/{session_id}/join", summary="Register a consented worker")
def post_join(session_id: str, body: JoinIn, db: DB = Depends(get_db)) -> dict:
    return join_session(db, session_id, body)


@app.get("/api/sessions/{session_id}/workers", summary="List workers in a session")
def read_workers(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> list:
    return list_workers(db, session_id, x_master_token)


@app.post("/api/workers/{worker_id}/heartbeat", summary="Record a worker heartbeat")
def post_heartbeat(
    worker_id: str,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return heartbeat(db, worker_id, x_worker_token)


@app.post("/api/workers/{worker_id}/capabilities", summary="Update safe worker capability measurements")
def post_capabilities(
    worker_id: str,
    body: CapabilityIn,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return update_capabilities(db, worker_id, x_worker_token, body)


@app.post("/api/workers/{worker_id}/pause", summary="Pause a worker and release its current task")
def post_pause(
    worker_id: str,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return pause_worker(db, worker_id, x_worker_token)


@app.post("/api/workers/{worker_id}/resume", summary="Resume a paused worker")
def post_resume(
    worker_id: str,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return resume_worker(db, worker_id, x_worker_token)


@app.post("/api/workers/{worker_id}/leave", summary="Leave a session and release current tasks")
def post_leave(
    worker_id: str,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return leave_worker(db, worker_id, x_worker_token)


@app.put("/api/sessions/{session_id}/settings", summary="Update coordinator settings")
def put_settings(
    session_id: str,
    body: SettingsIn,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return update_settings(db, session_id, x_master_token, body)


@app.post("/api/sessions/{session_id}/jobs", summary="Create a hash-chain or Mandelbrot job and its tasks")
def post_job(
    session_id: str,
    body: JobCreate,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return create_job(db, session_id, x_master_token, body)


@app.get("/api/sessions/{session_id}/jobs", summary="List jobs")
def read_jobs(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> list:
    return list_jobs(db, session_id, x_master_token)


@app.get("/api/jobs/{job_id}", summary="Fetch one job, including assembled output when complete")
def read_job(
    job_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return get_job(db, job_id, x_master_token)


@app.get("/api/jobs/{job_id}/tiles", summary="Pixel tiles accepted from workers")
def read_tiles(
    job_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> list:
    return job_tiles(db, job_id, x_master_token)


@app.get("/api/sessions/{session_id}/tasks", summary="List tasks for a session")
def read_tasks(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> list:
    return list_tasks(db, session_id, x_master_token)


@app.get("/api/tasks/{task_id}", summary="Fetch one task and its attempts")
def read_task(
    task_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return get_task(db, task_id, x_master_token)


@app.post("/api/sessions/{session_id}/tasks/claim", summary="Claim the oldest available task")
def post_claim(
    session_id: str,
    x_worker_id: Annotated[str | None, Header()] = None,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    if not x_worker_id:
        raise HTTPException(status_code=401, detail="invalid worker token")
    return claim_task(db, session_id, x_worker_id, x_worker_token)


@app.post("/api/tasks/{task_id}/progress", summary="Mark a task running and extend its lease")
def post_progress(
    task_id: str,
    body: ProgressIn,
    x_worker_id: Annotated[str | None, Header()] = None,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    if not x_worker_id:
        raise HTTPException(status_code=401, detail="invalid worker token")
    return report_progress(db, task_id, x_worker_id, x_worker_token, body)


@app.post("/api/tasks/{task_id}/result", summary="Submit a result for the current attempt")
def post_result(
    task_id: str,
    body: ResultIn,
    x_worker_id: Annotated[str | None, Header()] = None,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    if not x_worker_id:
        raise HTTPException(status_code=401, detail="invalid worker token")
    return submit_result(db, task_id, x_worker_id, x_worker_token, body)


@app.post("/api/tasks/{task_id}/release", summary="Return a live attempt to the queue")
def post_release(
    task_id: str,
    body: ReleaseIn,
    x_worker_id: Annotated[str | None, Header()] = None,
    x_worker_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    if not x_worker_id:
        raise HTTPException(status_code=401, detail="invalid worker token")
    return release_task(db, task_id, x_worker_id, x_worker_token, body)


@app.post("/api/tasks/{task_id}/requeue", summary="Requeue a failed or active task")
def post_requeue(
    task_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return requeue_task(db, task_id, x_master_token)


@app.post("/api/sessions/{session_id}/recover", summary="Apply heartbeat timeouts and expired leases")
def post_recover(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return recover(db, session_id, x_master_token)


@app.post("/api/sessions/{session_id}/test-disconnect", summary="Test-only worker disconnect")
def post_test_disconnect(
    session_id: str,
    body: DisconnectIn,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> dict:
    return test_disconnect(db, session_id, x_master_token, body.worker_id)


@app.get("/api/sessions/{session_id}/events", summary="Fetch recent coordinator events")
def read_events(
    session_id: str,
    x_master_token: Annotated[str | None, Header()] = None,
    db: DB = Depends(get_db),
) -> list:
    return list_events(db, session_id, x_master_token)


@app.websocket("/ws/{session_id}")
async def session_socket(session_id: str, websocket: WebSocket) -> None:
    await websocket.accept()
    worker_id: str | None = None
    tracked = False
    try:
        raw = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        worker_id = socket_identity(session_id, raw)
        if worker_id:
            hub.worker_socket(worker_id, 1)
            hub.track(worker_id, websocket)
            tracked = True
            await hub.broadcast(session_id, {"type": "changed", "scope": "workers"})
        await hub.register(session_id, websocket)
        await websocket.send_json({"type": "ready"})
        while True:
            message = await websocket.receive_json()
            if isinstance(message, dict) and message.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except HTTPException:
        await _close(websocket, 4401)
    except TimeoutError:
        await _close(websocket, 4401)
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("socket closed")
        await _close(websocket, 1011)
    finally:
        await hub.unregister(session_id, websocket)
        if tracked and worker_id:
            hub.untrack(worker_id, websocket)
            hub.worker_socket(worker_id, -1)
            await hub.broadcast(session_id, {"type": "changed", "scope": "workers"})


async def _close(websocket: WebSocket, code: int) -> None:
    try:
        await websocket.close(code=code)
    except Exception:
        return
