# ComputeLink

A browser-based distributed computing system that splits a workload across phones and laptops on the same Wi-Fi network, checks every returned result, and recovers work when a device disconnects.

One computer runs the master dashboard and the coordinator. Other devices open a join link or QR code, consent, and compute in a browser Web Worker. Workers do not assign work to each other, and the browser does not download executable code.

[![Repository](https://img.shields.io/badge/GitHub-ananyaguin%2FComputeLink-181717?logo=github)](https://github.com/ananyaguin/ComputeLink)
[![Java](https://img.shields.io/badge/Java-21-007396?logo=openjdk&logoColor=white)](https://openjdk.org/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.5.16-6DB33F?logo=springboot&logoColor=white)](https://spring.io/projects/spring-boot)
[![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Python](https://img.shields.io/badge/Python-AI%20service-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![React](https://img.shields.io/badge/React-19.3.1-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.10.0-F7931E?logo=scikitlearn&logoColor=white)](https://scikit-learn.org/)

## Overview

ComputeLink lets a small group of ordinary devices share one computational job without installing a native worker agent. The master creates a session, starts it, and publishes a join URL. Each worker that consents registers with the coordinator, reports a small set of browser capabilities, runs a fixed benchmark, and then asks for work.

The Java coordinator is the only assigner. It divides a job into tasks, chooses a pending task for the worker that asks, and attaches a lease and an attempt token. The worker computes in a background thread of the browser and posts the result. The coordinator accepts that result only when the attempt is still current and the value passes validation. Completed Mandelbrot tiles are painted on the master from the pixels the workers returned. A Python FastAPI service on port 8001 can recommend a worker. Java ignores that recommendation when the service is down or the numbers are unusable. The original Python coordinator remains in `backend/` as a behavioral reference. The React app calls Java on port 8080.

Three workloads are implemented. None of them run code uploaded by a user.

- **Hash chain.** A fixed 32-bit linear congruential sequence. The browser and the coordinator use the same integer arithmetic, and the coordinator recomputes the chain in full.
- **Mandelbrot tiles.** The master chooses image size, zoom, iterations, and tile count. Each task is one rectangle. The worker returns one byte per pixel plus a checksum. The coordinator checks the checksum and a sample of pixels, then stores the worker’s bytes. The master canvas assembles those bytes. The coordinator does not draw the displayed image.
- **Sum of squares.** Each task sums i² over an integer range up to 100,000. Java checks the value against the closed form, and a worker can store an integer prefix checkpoint. A small range may try WebGPU and is kept only when it matches the CPU sum.

The other documents in the repository root describe architecture, scheduling, checkpoints, offline behavior, the API, the schema, security, deployment, tests, and what is still unfinished. Local development still uses the Java process on 8080, the React app on 5173, and the optional prediction service on 8001. `docker-compose.yml` is an additional deployment sketch. It does not replace that local setup.

## Key Features

| Feature | Status |
| --- | --- |
| Multi-device worker registration through a session join link or QR code | Implemented |
| Consent checkbox required before a browser registers as a worker | Implemented |
| Capability report: logical processors, device-memory hint, browser, device type | Implemented. These are browser-reported values. The UI does not show CPU utilization or free RAM. |
| One-time hash-chain benchmark after join, stored as measured milliseconds | Implemented |
| Distributed Mandelbrot rendering, plus a hash-chain range workload | Implemented |
| Central task claim, status tracking, and per-attempt history | Implemented. Default assignment is eager claim. `COMPUTELINK_SCHEDULER=rule` uses the stored benchmark. `ai` asks the prediction service and falls back to the rule. |
| Task leases and attempt tokens | Implemented. Default lease is 45 seconds. A late result from an expired attempt is rejected. |
| Worker disconnection detection | Implemented. A worker is marked offline after the heartbeat timeout (default 15 seconds, at least three heartbeat intervals). A background sweep runs about every 2 seconds. |
| Retries and reassignment | Implemented. An unfinished task returns to the queue for another worker. After 5 attempts it is marked failed. |
| Result validation and image assembly | Implemented. Hash chains are recomputed. Mandelbrot tiles are checked by checksum and a pixel sample, then assembled in the master browser. A PNG download uses that canvas. |
| Real-time dashboard updates | Implemented. REST mutations plus a WebSocket refresh signal. |
| AI scheduling and prediction | Implemented as an optional service. Duration and unavailability models are not trained until `/v1/train` succeeds. Java records the decision and keeps assigning when the service is unavailable. No speedup is claimed. |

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

  Coordinator["Java coordinator<br/>Spring Boot on port 8080"]
  Database[("MySQL<br/>computelink_db")]
  Prediction["Prediction service<br/>FastAPI on port 8001"]

  Dashboard -->|"REST and WebSocket"| Coordinator
  Join -->|"REST, heartbeat, claim, result"| Coordinator
  Join --> WebWorker
  WebWorker -->|"checksum and pixels"| Join
  Coordinator --> Database
  Coordinator -->|"optional recommend, 300 ms timeout"| Prediction
  Dashboard -->|"POST /v1/allocate/recommend<br/>shown on AI Scheduler"| Prediction
```

Java owns sessions, workers, jobs, tasks, leases, validation, and events. MySQL is the durable store. Flyway versions `V1` and `V2` create the coordinator tables and the settings row. Hibernate `ddl-auto` is `none`. The prediction service does not read MySQL and does not assign tasks. Java calls it only when `COMPUTELINK_SCHEDULER=ai`. The dashboard also calls it so the AI Scheduler page can show the same recommendation. The Python coordinator in `backend/` and its SQLite file are not on this path.

```mermaid
erDiagram
  sessions ||--o{ workers : has
  sessions ||--o{ jobs : has
  sessions ||--o{ event_logs : has
  jobs ||--o{ tasks : splits
  workers ||--o{ tasks : assigned
  tasks ||--o{ task_attempts : tries
  tasks ||--o{ task_results : stores
  workers ||--o{ worker_telemetry : reports
  settings ||--|| settings : singleton
```

Live updates use `WebSocket /ws/{sessionId}`. The first message authenticates the socket. Later messages are `{type: "changed"}` refresh signals. Pixel data travels on the task-result HTTP request, not on the socket.

### Coordinator API

Interactive docs are served at `http://127.0.0.1:8080/swagger-ui.html` while the Java coordinator is running. `GET /api/sessions/{id}/schedule` returns counts for the active scheduler. It is not a cross-strategy speedup.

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

The dev server is `vite --host 0.0.0.0 --port 5173`. If that port is taken, Vite prints another one. The page calls the Java coordinator on port 8080 directly. Set `VITE_BACKEND_PORT` to point it somewhere else. It does not depend on the Vite proxy for API or WebSocket traffic.

### Java coordinator

| Piece | Version |
| --- | --- |
| Java | 21 |
| Spring Boot | 3.5.16 |
| Hibernate | 6.6, `ddl-auto: none` |
| Flyway | 11.7.2 |
| MySQL Connector/J | 9.7.0 |

Claim uses `SELECT ... FOR UPDATE` at `READ COMMITTED`. A second worker waits on the row and then takes the next task, or receives no task.

### Python reference coordinator

`backend/` is the original FastAPI coordinator on port 8000. It is still in the repository. The React app does not call it unless `VITE_BACKEND_PORT=8000`.

### Database

MySQL database `computelink_db`. Tables: `settings`, `sessions`, `workers`, `jobs`, `tasks`, `task_attempts`, `task_results`, `worker_telemetry`, `event_logs`. `tasks.result_id` is a string, not a foreign key. Seeds and checksums are unsigned 32-bit values stored in integer columns wide enough to hold them.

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

There are no user accounts and no JWT. Master, join, and worker tokens are random URL-safe strings stored as SHA-256 hashes.

## How It Works

**Master.** The dashboard creates the session, holds the master token, starts and stops distribution, creates jobs, and displays workers, tasks, events, and the assembled image.

**Worker.** The join page shows the consent text. After the person checks the box and joins, the page heartbeats, runs the benchmark, and claims tasks up to the concurrent-task limit. Pause, leave, and tab close release unfinished work.

1. The master creates a session. The coordinator stores a hashed master token and a hashed join token, and returns a join URL built from the detected LAN address.
2. The dashboard rewrites that URL to the LAN address and the port the page is actually open on, and shows a QR code.
3. A worker opens the link, reads the consent text, and registers a display name. The coordinator stores hashed worker credentials and the reported browser facts.
4. The worker runs a fixed hash-chain benchmark and posts the elapsed time.
5. The master starts the session and creates a hash-chain job or a Mandelbrot job. The coordinator splits it into pending tasks. Mandelbrot geometry is stored on the job. Each task is one tile index.
6. An online, unpaused worker whose current leases are under the limit claims a task. Eager mode takes the oldest pending or requeued task. Rule mode uses the stored benchmark. AI mode uses a validated prediction, or the rule when the prediction service does not answer. The claim creates an attempt id, a lease token, and a lease expiry. The event message starts with `strategy=`.
7. The Web Worker computes the range or the tile. Progress posts extend the lease.
8. The worker submits the result. A hash-chain value must match a full server recompute. A Mandelbrot body must match the tile size, the checksum, and a sample of pixels. The stored Mandelbrot payload is the worker’s bytes.
9. The master loads completed tiles and paints them. **Download final PNG** exports that canvas. **Measure local baseline** times the same Mandelbrot parameters in the master browser. Distributed wall time includes waiting and network transfer, so it is not always shorter than the local run.
10. If a heartbeat times out, a lease expires, the worker leaves, or the disconnect test runs, completed tasks stay completed. Unfinished tasks return to pending unless they have already used 5 attempts, in which case they fail. Another worker can claim the requeued task. A result that arrives with the old lease token is rejected with HTTP 409.

Task statuses are `PENDING`, `ASSIGNED`, `RUNNING`, `COMPLETED`, `FAILED`, and `REQUEUED`. A worker is `left` after leave, `offline` when the heartbeat window has passed, `paused` when the person pauses, and `online` otherwise.

## AI Integration

The prediction service is a second FastAPI application. Its role is to answer prediction requests. It does not create sessions, register workers, store tasks, or assign work.

The master dashboard builds a request from the live session: worker availability, benchmark time, in-flight tasks, missed heartbeats, recent failed or expired attempts, and disconnect events whose messages name that worker. It `POST`s that body to `/v1/allocate/recommend`. The AI Scheduler page shows the recommended worker, suitability, unavailability risk, predicted duration, and the reasons. The page label **Applied by coordinator** reflects the prediction service, which always returns `applied: false` because the service does not assign work.

Java applies a prediction only when `COMPUTELINK_SCHEDULER=ai`, the HTTP call returns 200 within 300 ms, and suitability, failure risk, and predicted duration are inside the accepted ranges. If the recommended worker is someone else who is actually available and has a lower expected time, this claim waits. Otherwise Java assigns the oldest task and records the predicted duration. If the call fails, Java uses the benchmark rule and records that fallback. Default mode is `eager`, which does not call the service.

No duration model is trained. `GET /v1/models` on this machine reported `duration_trained: false` and `failure_trained: false`. Heuristics are what the service returns until `/v1/train` succeeds with at least 24 rows. `ai-service/EVALUATION.md` says the same. A synthetic training test is not a product result.

Measured in the Java tests, not on a browser workload: the rule decision averaged 56 ns per call, and one rule-mode claim completed in 8 ms including the database lock. Those numbers are scheduling overhead. They are not a job-time comparison, and they are not a speedup.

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

These commands were written for macOS. This checkout was built with Java 21 (Temurin), Node.js, and a local MySQL server. The default `java` on this Mac may be newer than 21, so set `JAVA_HOME` to the Temurin 21 home before Maven.

### Prerequisites

- JDK 21
- MySQL, with a database named `computelink_db`
- Node.js and npm
- Python 3 only for the optional prediction service and the reference coordinator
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

Terminal 1, Java coordinator:

```bash
cd ComputeLink/backend-java
cp .env.example .env
# edit .env. The file is gitignored. Do not commit it.
set -a
source .env
set +a
export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
./mvnw spring-boot:run
```

Flyway applies migrations on startup. The API listens on port 8080.

Terminal 2, dashboard and worker UI:

```bash
cd ComputeLink/frontend
npm run dev
```

Terminal 3, optional prediction service:

```bash
cd ComputeLink
ai-service/.venv/bin/python -m uvicorn app.main:app --app-dir ai-service --host 0.0.0.0 --port 8001
```

The dashboard still loads if Terminal 3 is not running. The AI Scheduler page then says the prediction service is unreachable. With the default scheduler, Java keeps using eager claim.

### Docker

`compose.yml` builds the Java coordinator, the frontend, MySQL 8.4, and the prediction service. Copy `backend-java/.env.example` to `backend-java/.env` is for local Maven. Compose reads `DB_USERNAME`, `DB_PASSWORD`, and `DB_ROOT_PASSWORD` from the shell environment. It does not contain those values.

```bash
export DB_USERNAME=computelink
export DB_PASSWORD=change-me
export DB_ROOT_PASSWORD=change-me-root
docker compose up --build
```

Published ports: MySQL 3306, coordinator 8080, frontend 5173, prediction 8001. Java waits until MySQL is healthy, then runs Flyway. The coordinator does not wait for the prediction service. Docker was not available on the machine used to write this file, so this compose file has not been started here.

On the master Mac, open [http://localhost:5173](http://localhost:5173). Create a session. The join URL and QR code use this machine’s LAN address and the port the page is actually open on, for example `http://192.168.1.20:5173/join/...`.

Other devices must open **that** URL. `localhost` only reaches the master computer. The page loads from the Vite port. API and WebSocket calls go to the same host on port **8080**. Prediction calls go to the same host on port **8001**. If macOS asks, allow incoming connections for Node and Java.

If the detected address is a VPN interface, stop the coordinator and start it with the Wi-Fi address:

```bash
SWARM_LAN_IP=192.168.1.20 ./mvnw spring-boot:run
```

Then choose **New join link** so the QR code uses the new address.

Coordinator API docs: [http://127.0.0.1:8080/swagger-ui.html](http://127.0.0.1:8080/swagger-ui.html).

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `SWARM_LAN_IP` | UDP route lookup, falling back to `127.0.0.1` | Address embedded in join links. Set this when detection picks a VPN interface. |
| `SWARM_FRONTEND_PORT` | `5173` | Port stored on the server-side join URL. The dashboard replaces it with the port the page is actually open on. |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | `localhost`, `3306`, `computelink_db` | MySQL connection for the Java coordinator. |
| `DB_USERNAME`, `DB_PASSWORD` | none | Required. Never commit the real values. |
| `DB_SSL_MODE` | `VERIFY_IDENTITY` | JDBC `sslMode`. Use `DISABLED` for local MySQL; leave default for TiDB Cloud. |
| `COMPUTELINK_SCHEDULER` | `eager` | `eager`, `rule`, or `ai`. |
| `COMPUTELINK_AI_URL` | `http://127.0.0.1:8001` | Prediction service. Used only in `ai` mode. |
| `VITE_BACKEND_PORT` | `8080` | Port the browser uses for coordinator HTTP and WebSocket calls. |
| `VITE_AI_PORT` | `8001` | Port the browser uses for the prediction service. |
| `AI_MODEL_DIR` | `ai-service/data` | Directory for `duration.joblib`, `failure.joblib`, and `meta.json`. |

Dropping rows in `computelink_db` resets coordinator data. Deleting `ai-service/data/` removes saved models. The Python SQLite file `backend/data/swarm.db` is only used by the reference coordinator.

### First session

1. Create a session and start it.
2. Open the join link on another device, or in another browser on this Mac.
3. Read the consent text, check the box, and choose **Join as Worker**.
4. Worker Fleet shows the socket, heartbeat, logical processors, memory hint, and benchmark.
5. In Job Management, create a hash-chain job or a Mandelbrot job. The Mandelbrot form defaults to 480×360, zoom 1, 80 iterations, and 12 tiles. Quality presets set the iteration count to 40 (draft), 80 (standard), or 160 (fine). The iteration field remains editable from 16 to 200.
6. Connected workers that are not paused claim tasks. Analytics fills in after real tasks finish.

## Testing

There is no frontend unit-test script and no coverage report. `npm run build` runs `tsc --noEmit` and then the Vite production build.

Java coordinator tests, from `backend-java`. They use `computelink_db` when `DB_USERNAME` and `DB_PASSWORD` are set, and they roll back or delete only the rows they create.

```bash
cd backend-java
set -a
source .env
set +a
export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
./mvnw test
```

The latest run of that command in this checkout was 28 tests, 0 failures, 0 skipped. That includes session, worker, job, claim, lease, result, recovery, WebSocket, concurrent claim, rule scheduling, prediction fallback, and a committed-session read.

Python reference coordinator tests, from the repository root:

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

- Java coordinator on port 8080, MySQL, and browser workers.
- Eager, rule, and AI claim modes. AI falls back to the rule when the prediction service is down.
- Leases, heartbeat timeout, retries, and result checks.
- Mandelbrot assembly from worker pixels, with a checksum and a pixel sample rather than a full server-side render of every tile.
- Heuristic predictions. A saved scikit-learn model exists only after a successful `/v1/train` call. None is trained in this checkout.

### Not verified here

- Two physical devices on a LAN. The automated tests and a single computer do not prove that.
- A process restart of the Java coordinator while a job is in flight. A committed session was read back in a later transaction. The JVM was not stopped and started around that row.
- Docker Compose. Docker was not available when this file was written.
- Equivalent browser workloads for eager, rule, and AI. Do not read the 56 ns decision time or the 8 ms claim as a speedup.
- Frontend unit tests. `npm run build` is the frontend check. There is no browser test runner in `package.json`.

### Still open

- Train the duration and unavailability models on real ComputeLink history before describing them as trained.
- Add a project license, a demo video, and continuous integration.

No scheduling speedup is claimed.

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
