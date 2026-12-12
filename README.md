# ComputeLink

A browser-based distributed computing system that splits a workload across phones and laptops on the same Wi-Fi network, checks every returned result, and recovers work when a device disconnects.

One computer runs the master dashboard and the coordinator. Other devices open a join link or QR code, consent, and compute in a browser Web Worker. Workers do not assign work to each other, and the browser does not download executable code.

[![Repository](https://img.shields.io/badge/GitHub-ananyaguin%2FComputeLink-181717?logo=github)](https://github.com/ananyaguin/ComputeLink)
[![Python](https://img.shields.io/badge/Python-3.14.7-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.167.0-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![SQLite](https://img.shields.io/badge/SQLite-SQLAlchemy%202.1-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![React](https://img.shields.io/badge/React-19.3.1-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.10.0-F7931E?logo=scikitlearn&logoColor=white)](https://scikit-learn.org/)

## Overview

ComputeLink lets a small group of ordinary devices share one computational job without installing a native worker agent. The master creates a session, starts it, and publishes a join URL. Each worker that consents registers with the coordinator, reports a small set of browser capabilities, runs a fixed benchmark, and then asks for work.

The coordinator is the only assigner. It divides a job into tasks, gives a worker the oldest pending task, and attaches a lease and an attempt token. The worker computes in a background thread of the browser and posts the result. The coordinator accepts that result only when the attempt is still current and the value passes validation. Completed Mandelbrot tiles are painted on the master from the pixels the workers returned.

Two workloads are implemented:

- **Hash chain.** A fixed 32-bit linear congruential sequence. The browser and the coordinator use the same integer arithmetic, and the coordinator recomputes the chain in full.
- **Mandelbrot tiles.** The master chooses image size, zoom, iterations, and tile count. Each task is one rectangle. The worker returns one byte per pixel plus a checksum. The coordinator checks the checksum and a sample of pixels, then stores the worker’s bytes. The master canvas assembles those bytes. The coordinator does not draw the displayed image.

## Key Features

| Feature | Status |
| --- | --- |
| Multi-device worker registration through a session join link or QR code | Implemented |
| Consent checkbox required before a browser registers as a worker | Implemented |
| Capability report: logical processors, device-memory hint, browser, device type | Implemented. These are browser-reported values. The UI does not show CPU utilization or free RAM. |
| One-time hash-chain benchmark after join, stored as measured milliseconds | Implemented |
| Distributed Mandelbrot rendering, plus a hash-chain range workload | Implemented |
| Central task claim, status tracking, and per-attempt history | Implemented. Assignment is eager claim: the oldest pending or requeued task goes to the first eligible worker that asks. |
| Task leases and attempt tokens | Implemented. Default lease is 45 seconds. A late result from an expired attempt is rejected. |
| Worker disconnection detection | Implemented. A worker is marked offline after the heartbeat timeout (default 15 seconds, at least three heartbeat intervals). A background sweep runs about every 2 seconds. |
| Retries and reassignment | Implemented. An unfinished task returns to the queue for another worker. After 5 attempts it is marked failed. |
| Result validation and image assembly | Implemented. Hash chains are recomputed. Mandelbrot tiles are checked by checksum and a pixel sample, then assembled in the master browser. A PNG download uses that canvas. |
| Real-time dashboard updates | Implemented. REST mutations plus a WebSocket refresh signal. |
| AI scheduling and prediction | Partially implemented. A separate service can score workers and recommend one. The coordinator does not call it and does not change assignment. See [AI Integration](#ai-integration). |

The master dashboard pages are Overview, Worker Fleet, Job Management, Task Distribution, AI Scheduler, Failure Recovery, Analytics, and Settings.

**Simulate Worker Disconnect** on Failure Recovery is a labeled test control. It closes that worker’s socket and returns unfinished tasks to the queue. It is not a hardware-failure detector. Closing the worker tab has the same recovery effect after the heartbeat timeout. Completed tasks stay completed.

## System Architecture

```mermaid
flowchart TB
  subgraph devices [Browsers on the same Wi-Fi]
    Dashboard["Master dashboard<br/>React, TypeScript, Vite"]
    Join["Worker page<br/>/join/{sessionId}"]
    WebWorker["Web Worker<br/>hash chain or Mandelbrot tile"]
  end

  Coordinator["Coordinator<br/>FastAPI on port 8000"]
  Database[("SQLite<br/>backend/data/swarm.db")]
  Prediction["Prediction service<br/>FastAPI on port 8001"]

  Dashboard -->|"REST and WebSocket"| Coordinator
  Join -->|"REST, heartbeat, claim, result"| Coordinator
  Join --> WebWorker
  WebWorker -->|"checksum and pixels"| Join
  Coordinator --> Database
  Dashboard -->|"POST /v1/allocate/recommend<br/>shown on AI Scheduler"| Prediction
```

The coordinator owns sessions, workers, jobs, tasks, leases, validation, and events. SQLite is the only database. The prediction service has its own process and its own model files. It does not read `swarm.db`, and the coordinator does not send it HTTP requests. The master dashboard calls it directly so the AI Scheduler page can show a recommendation.

Live updates use `WebSocket /ws/{sessionId}`. The first message authenticates the socket. Later messages are `{type: "changed"}` refresh signals. Pixel data travels on the task-result HTTP request, not on the socket.

### Coordinator API

Interactive docs are served at `http://127.0.0.1:8000/docs` while the coordinator is running.

| Action | Method and path |
| --- | --- |
| Health | `GET /api/health` |
| LAN config | `GET /api/config` |
| Settings | `GET /api/settings` |
| Create session | `POST /api/sessions` |
| Session details | `GET /api/sessions/{id}` with `X-Master-Token` |
| Start or stop | `POST /api/sessions/{id}/start` and `/stop` |
| Rotate join link | `POST /api/sessions/{id}/join-token` |
| Join preview and join | `GET /api/sessions/{id}/join-info`, `POST /api/sessions/{id}/join` |
| Workers, heartbeat, capabilities | `GET /api/sessions/{id}/workers`, `POST /api/workers/{id}/heartbeat`, `POST /api/workers/{id}/capabilities` |
| Pause, resume, leave | `POST /api/workers/{id}/pause`, `/resume`, `/leave` |
| Jobs and tiles | `POST /api/sessions/{id}/jobs`, `GET /api/jobs/{id}`, `GET /api/jobs/{id}/tiles` |
| Claim, progress, result, release | `POST /api/sessions/{id}/tasks/claim`, `POST /api/tasks/{id}/progress`, `/result`, `/release` |
| Requeue and lease recovery | `POST /api/tasks/{id}/requeue`, `POST /api/sessions/{id}/recover` |
| Test disconnect | `POST /api/sessions/{id}/test-disconnect` with `{worker_id}` |
| Events | `GET /api/sessions/{id}/events` |

Most request bodies are limited to 64 KB. A task result may be up to 400 KB so a Mandelbrot tile can include its pixels. Each tile is capped at 160,000 pixels. A 4000×4000 image fits in 100 tiles.

Access uses opaque tokens stored as SHA-256 hashes and compared in constant time. There are no user accounts and no JWT. The master token stays in the dashboard browser’s `localStorage`. Worker credentials stay in that tab’s `sessionStorage`. Join links expire (default 12 hours) and work only for the session that issued them.

## Technology Stack

Versions below are the packages installed in this project’s lockfiles and virtual environments.

### Frontend

| Piece | Version |
| --- | --- |
| React and React DOM | 19.3.1 |
| TypeScript | 5.9.3 |
| Vite | 7.3.8 |
| Tailwind CSS and `@tailwindcss/vite` | 4.3.5 |
| Recharts | 2.15.4 |
| qrcode.react | 4.2.0 |
| Node.js used for this checkout | 24.18.1 |
| npm used for this checkout | 11.16.0 |

The dev server is `vite --host 0.0.0.0 --port 5173`. If that port is taken, Vite prints another one. The page calls the coordinator on port 8000 directly. It does not depend on the Vite proxy for API or WebSocket traffic.

### Backend

| Piece | Version |
| --- | --- |
| Python | 3.14.7 |
| FastAPI | 0.167.0 |
| Uvicorn | 0.56.0 |
| Pydantic | 2.14.4 |
| SQLAlchemy | 2.1.10 |
| websockets | 16.1.1 |
| httpx | 0.29.0, used by the tests |

Run Uvicorn as one process. The coordinator uses a process-wide lock around claim and SQLite.

### Database

SQLite, file `backend/data/swarm.db` by default. Tables: `settings`, `sessions`, `workers`, `jobs`, `tasks`, `task_attempts`, `task_results`, `worker_telemetry`, `event_logs`.

### Distributed computing

Computation stays in the browser Web Worker (`frontend/src/compute.worker.ts`). The matching checks live in `frontend/src/hashchain.ts`, `frontend/src/mandelbrot.ts`, and `backend/app/compute.py`. Integer arithmetic is shared so Python and JavaScript agree.

Default coordinator timing, editable in Settings:

| Setting | Default | Allowed range |
| --- | --- | --- |
| Heartbeat interval | 4 seconds | 1–30 |
| Heartbeat timeout | 15 seconds | At least three intervals |
| Task lease | 45 seconds | 1–300 |
| Concurrent tasks per worker | 1 | 1–4 |
| Benchmark steps | 200,000 | |
| Max attempts before a task fails | 5 | Fixed in the coordinator |

### AI service

| Piece | Version |
| --- | --- |
| FastAPI and Uvicorn | 0.167.0 and 0.56.0 |
| scikit-learn | 1.10.0 |
| pandas | 2.3.3 |
| NumPy | 2.5.5 |
| joblib | 1.6.0, used to save fitted models |

Java, Spring Boot, MySQL, and JWT do not appear in this repository.

## How It Works

**Master.** The dashboard creates the session, holds the master token, starts and stops distribution, creates jobs, and displays workers, tasks, events, and the assembled image.

**Worker.** The join page shows the consent text. After the person checks the box and joins, the page heartbeats, runs the benchmark, and claims tasks up to the concurrent-task limit. Pause, leave, and tab close release unfinished work.

1. The master creates a session. The coordinator stores a hashed master token and a hashed join token, and returns a join URL built from the detected LAN address.
2. The dashboard rewrites that URL to the LAN address and the port the page is actually open on, and shows a QR code.
3. A worker opens the link, reads the consent text, and registers a display name. The coordinator stores hashed worker credentials and the reported browser facts.
4. The worker runs a fixed hash-chain benchmark and posts the elapsed time.
5. The master starts the session and creates a hash-chain job or a Mandelbrot job. The coordinator splits it into pending tasks. Mandelbrot geometry is stored on the job. Each task is one tile index.
6. An online, unpaused worker whose current leases are under the limit claims the oldest pending or requeued task. The claim creates an attempt id, a lease token, and a lease expiry.
7. The Web Worker computes the range or the tile. Progress posts extend the lease.
8. The worker submits the result. A hash-chain value must match a full server recompute. A Mandelbrot body must match the tile size, the checksum, and a sample of pixels. The stored Mandelbrot payload is the worker’s bytes.
9. The master loads completed tiles and paints them. **Download final PNG** exports that canvas. **Measure local baseline** times the same Mandelbrot parameters in the master browser. Distributed wall time includes waiting and network transfer, so it is not always shorter than the local run.
10. If a heartbeat times out, a lease expires, the worker leaves, or the disconnect test runs, completed tasks stay completed. Unfinished tasks return to pending unless they have already used 5 attempts, in which case they fail. Another worker can claim the requeued task. A result that arrives with the old lease token is rejected with HTTP 409.

Task statuses are `PENDING`, `ASSIGNED`, `RUNNING`, `COMPLETED`, `FAILED`, and `REQUEUED`. A worker is `left` after leave, `offline` when the heartbeat window has passed, `paused` when the person pauses, and `online` otherwise.

## AI Integration

The prediction service is a second FastAPI application. Its role is to answer prediction requests. It does not create sessions, register workers, store tasks, or assign work.

The master dashboard builds a request from the live session: worker availability, benchmark time, in-flight tasks, missed heartbeats, recent failed or expired attempts, and disconnect events whose messages name that worker. It `POST`s that body to `/v1/allocate/recommend`. The AI Scheduler page shows the recommended worker, suitability, unavailability risk, predicted duration, and the reasons. The **Applied by coordinator** field is **No**. Assignment on port 8000 remains eager claim.

Until at least 24 measured rows are submitted to `POST /v1/train`, every number is a named heuristic:

- **Suitability** is heartbeat reliability × benchmark speed × current load × a recent-failure factor. A missing benchmark uses a speed factor of 0.5. An unavailable worker scores 0.
- **Duration** uses the mean of that worker’s finished tasks of the same kind, scaled by complexity, once three samples exist. A hash-chain task with no such history uses `benchmark_ms × complexity / benchmark_iters`. Other kinds without history return no number.
- **Unavailability risk** estimates the chance the worker becomes unavailable to ComputeLink. Inputs are missed heartbeats, the disconnect count supplied by the caller, recent task failures, and current availability. Heartbeat latency samples are not stored, so they are not an input. This is not a hardware-failure model.
- **Allocation** ranks available workers by predicted duration × (1 + unavailability risk) × (1 + in-flight tasks), and only for a pending or requeued task.

`POST /v1/train` fits a scikit-learn `LinearRegression` for duration and a `LogisticRegression` for unavailability when the sample is large enough and, for failure, both outcomes are present. Models are saved with joblib under `ai-service/data/` (or `AI_MODEL_DIR`) together with `meta.json`. The response includes holdout MAE, R², or accuracy from a 25% split of the submitted rows. Those figures describe that file. They are not a scheduling result. `ai-service/train.py` is the command-line path to the same function. `ai-service/EVALUATION.md` records that no production model has been trained on ComputeLink history.

`POST /v1/experiments/score` averages submitted runs labeled `round_robin`, `eager_claim`, or `ai_assisted`. A strategy with no submitted runs stays at zero runs. The service does not invent the missing strategy. Round-robin scheduling itself is not implemented in the coordinator.

Prediction endpoints:

| Method | Path |
| --- | --- |
| GET | `/v1/health`, `/v1/models`, `/v1/report` |
| POST | `/v1/workers/suitability`, `/v1/workers/failure-risk` |
| POST | `/v1/tasks/duration`, `/v1/allocate/recommend` |
| POST | `/v1/train`, `/v1/experiments/score` |

### Planned

These items are described in `ai-service/README.md` as the contract for a future coordinator. They are not implemented:

- A Java or Spring Boot coordinator that calls the prediction API, validates the JSON, and falls back to eager claim when the call fails.
- MySQL tables that store each prediction beside the measured task duration.
- Using a recommendation to choose the worker.
- A recorded comparison of round-robin, eager claim, and AI-assisted scheduling on real jobs.

## Project Structure

```text
ComputeLink/
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── test_flow.py          # Coordinator integration tests
│   ├── data/                 # SQLite file, gitignored
│   └── app/
│       ├── main.py           # FastAPI routes, body limits, WebSocket, sweep
│       ├── services.py       # Sessions, claim, leases, validation, recovery
│       ├── models.py         # SQLAlchemy tables
│       ├── schemas.py        # Request validation
│       ├── compute.py        # Hash chain and Mandelbrot checks
│       ├── database.py       # SQLite engine
│       ├── hub.py            # WebSocket rooms
│       ├── config.py         # Paths, ports, LAN address
│       └── clock.py          # Clock that tests can advance
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx           # Dashboard at /, worker UI at /join/:id
│       ├── api.ts            # Coordinator client
│       ├── origin.ts         # API, WebSocket, and prediction origins
│       ├── hashchain.ts
│       ├── mandelbrot.ts
│       ├── compute.worker.ts
│       ├── pages/Join.tsx
│       └── master/           # Dashboard pages
└── ai-service/
    ├── requirements.txt
    ├── README.md             # Prediction API and the future coordinator contract
    ├── EVALUATION.md         # Current model and experiment status
    ├── train.py
    ├── test_ai.py
    ├── data/                 # Saved models, gitignored
    └── app/
        ├── main.py           # Prediction routes
        └── predict.py        # Heuristics, training, recommendations
```

## Installation and Setup

These commands were written for macOS. This checkout was built with Python 3.14.7, Node.js 24.18.1, and npm 11.16.0.

### Prerequisites

- Python 3.14
- Node.js and npm
- Devices that will join must be on the same Wi-Fi as the master Mac

### Clone and install

```bash
git clone https://github.com/ananyaguin/ComputeLink.git
cd ComputeLink

python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt

python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -r ai-service/requirements.txt

cd frontend
npm install
cd ..
```

### Run

Leave each process running in its own terminal.

Terminal 1, coordinator:

```bash
cd ComputeLink
source .venv/bin/activate
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Terminal 2, dashboard and worker UI:

```bash
cd ComputeLink/frontend
npm run dev
```

Terminal 3, prediction service:

```bash
cd ComputeLink
ai-service/.venv/bin/python -m uvicorn app.main:app --app-dir ai-service --host 0.0.0.0 --port 8001
```

The dashboard still loads if Terminal 3 is not running. The AI Scheduler page then says the prediction service is unreachable, and assignment stays eager claim.

On the master Mac, open [http://localhost:5173](http://localhost:5173). Create a session. The join URL and QR code use this machine’s LAN address and the port the page is actually open on, for example `http://192.168.1.20:5173/join/...`.

Other devices must open **that** URL. `localhost` only reaches the master computer. The page loads from the Vite port. API and WebSocket calls go to the same host on port **8000**. Prediction calls go to the same host on port **8001**. If macOS asks, allow incoming connections for Node and Python.

If the detected address is a VPN interface, stop the coordinator and start it with the Wi-Fi address:

```bash
SWARM_LAN_IP=192.168.1.20 uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Then choose **New join link** so the QR code uses the new address.

Coordinator API docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `SWARM_LAN_IP` | UDP route lookup, falling back to `127.0.0.1` | Address embedded in join links. Set this when detection picks a VPN interface. |
| `SWARM_FRONTEND_PORT` | `5173` | Port stored on the server-side join URL. The dashboard replaces it with the port the page is actually open on. |
| `SWARM_BACKEND_PORT` | `8000` | Port shown in Settings. It must match the Uvicorn port. |
| `SWARM_DB` | `backend/data/swarm.db` | SQLite file. |
| `SWARM_DISABLE_SWEEP` | unset | Tests set this to `1` so the background sweep does not run. Leave it unset in normal use. |
| `VITE_BACKEND_PORT` | `8000` | Port the browser uses for coordinator HTTP and WebSocket calls. |
| `VITE_AI_PORT` | `8001` | Port the browser uses for the prediction service. |
| `AI_MODEL_DIR` | `ai-service/data` | Directory for `duration.joblib`, `failure.joblib`, and `meta.json`. |

Deleting `backend/data/swarm.db` resets coordinator data. Deleting `ai-service/data/` removes saved models.

### First session

1. Create a session and start it.
2. Open the join link on another device, or in another browser on this Mac.
3. Read the consent text, check the box, and choose **Join as Worker**.
4. Worker Fleet shows the socket, heartbeat, logical processors, memory hint, and benchmark.
5. In Job Management, create a hash-chain job or a Mandelbrot job. The Mandelbrot form defaults to 480×360, zoom 1, 80 iterations, and 12 tiles. Quality presets set the iteration count to 40 (draft), 80 (standard), or 160 (fine). The iteration field remains editable from 16 to 200.
6. Connected workers that are not paused claim tasks. Analytics fills in after real tasks finish.

## Testing

There is no frontend unit-test script and no coverage report. `npm run build` runs `tsc --noEmit` and then the Vite production build.

Coordinator tests, from the repository root:

```bash
source .venv/bin/activate
python backend/test_flow.py
```

`backend/test_flow.py` is a `unittest` module. It uses a temporary SQLite file, sets `SWARM_LAN_IP=192.168.9.9`, and disables the background sweep. The eight tests cover:

- Hash-chain parity between the Python implementation and the browser implementation, executed with Node.
- The 64 KB body limit.
- Join-token scope and expiry.
- Worker registration, pause, verified and rejected results, leases, and leave.
- WebSocket authentication and the change broadcast.
- Mandelbrot checksum and pixel-sample validation, including the tiles endpoint.
- Test disconnect: unfinished work is requeued, a completed task stays completed, and a stale result is rejected with 409.
- The fifth expired attempt fails the task.

Prediction tests:

```bash
ai-service/.venv/bin/python ai-service/test_ai.py
```

The seven tests check that the service does not assign tasks, that an unavailable worker scores zero, that a short history stays a heuristic, that fewer than 24 rows do not produce a trained model, that a submitted training set returns holdout metrics, that a completed task is not given a new recommendation, and that experiment scoring uses only the runs in the request. One training test uses a synthetic line so the training path can be executed. That fixture is not ComputeLink traffic, and `ai-service/EVALUATION.md` does not treat it as a product result.

## Current Limitations and Future Improvements

### What works today

- One Python coordinator, one SQLite file, and browser workers on a LAN.
- Eager-claim assignment, leases, heartbeat timeout, retries, and result checks.
- Mandelbrot assembly from worker pixels, with a checksum and a pixel sample rather than a full server-side render of every tile.
- A separate prediction service that explains a recommendation and leaves the decision to the coordinator. In this repository the coordinator ignores that recommendation.
- Heuristic predictions. A saved scikit-learn model exists only after a successful `/v1/train` call.

### Planned

- Move coordination to Java 21 and Spring Boot, with the Python service kept for prediction.
- Store sessions and prediction-versus-actual durations in MySQL.
- Let the coordinator apply a recommendation, record the outcome, and compare round-robin, eager claim, and AI-assisted runs with measured job time, task duration, utilization, fairness, retries, and recovery time.
- Train the duration and unavailability models on real ComputeLink history before describing them as trained.
- Add a project license, screenshots, a demo video, frontend tests, and continuous integration.

No scheduling speedup is claimed. No experiment comparing the three strategies has been recorded.

## Screenshots and Demo

Screenshots and a demonstration video are not in the repository yet. Add the files below, then replace each placeholder with an image or link.

| Placeholder | Suggested capture |
| --- | --- |
| `docs/screenshots/dashboard.png` | Master dashboard with an active session and the LAN join QR code |
| `docs/screenshots/worker.png` | Worker page after consent, showing benchmark and a claimed tile |
| `docs/screenshots/mandelbrot.png` | Assembled Mandelbrot image and the PNG download control |
| `docs/screenshots/recovery.png` | Failure Recovery timeline after a disconnect test |
| `docs/screenshots/scheduler.png` | AI Scheduler recommendation with **Applied by coordinator: No** |
| `docs/demo/computelink.mp4` | A short recording of two devices joining, rendering, and recovering a disconnected worker |

## Contributing

Issues and pull requests can be opened on [github.com/ananyaguin/ComputeLink](https://github.com/ananyaguin/ComputeLink). There is no `CONTRIBUTING` guide or code of conduct in the repository yet.

Please keep coordinator changes covered by `backend/test_flow.py` and prediction changes covered by `ai-service/test_ai.py`. The prediction service should keep returning recommendations. Task assignment stays in the coordinator.

## License

This repository does not include a `LICENSE` file. No open-source license is granted by this README. Add a license file before treating the project as reusable under a specific license.
