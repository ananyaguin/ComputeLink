# ComputeLink

Browser-based distributed computing. One Mac is the master. Other phones and laptops on the same Wi-Fi join with a link or QR code, consent, and run hash-chain or Mandelbrot tasks in a Web Worker. The Python coordinator assigns work, checks every result, and drops late results from expired attempts.

Workers never send tasks to each other. The browser never downloads executable code. The only computation is the hash chain in `frontend/src/hashchain.ts`, matched by `backend/app/compute.py`.

## Architecture

- **Master UI** (`/`): create a session, share a LAN join URL, start and stop the session, watch workers, create jobs, and inspect tasks.
- **Worker UI** (`/join/{sessionId}?token=...`): consent, register, heartbeat, benchmark, claim tasks, and run them in a Web Worker.
- **Prediction service** (optional FastAPI on port 8001): suitability, duration, and unavailability estimates. It does not assign tasks. The coordinator on port 8000 still uses eager claim. See `ai-service/README.md`. There is no Java or MySQL module in this repository.
- **Coordinator** (FastAPI on port 8000): SQLite via SQLAlchemy, REST for every mutation, WebSockets for live refresh. The browser calls `http://<page-host>:8000` directly. `localhost` on the master becomes `127.0.0.1`. Another device uses the same host it opened, on port 8000. Task rows carry a lease and an attempt token. A result is stored only when the attempt is still current and the value matches a server-side recompute.
- A worker is marked offline only after the heartbeat timeout (default 15 seconds, at least three intervals), not after one missed beat.
- Join links use this Mac’s LAN address and the port the page is actually open on. They are not hardcoded to one IP or to port 5173.

Logical processors and the device-memory hint are browser-reported. Benchmark and task times are measured. The UI does not show CPU utilization or free RAM.

## Mac setup

From the project directory:

```bash
cd /Users/AnanyasMac/Desktop/ComputeLink

python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt

cd frontend
npm install
cd ..
```

## Run

Use two terminals. Leave both running.

Terminal 1, coordinator:

```bash
cd /Users/AnanyasMac/Desktop/ComputeLink
source .venv/bin/activate
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Terminal 2, interface:

```bash
cd /Users/AnanyasMac/Desktop/ComputeLink/frontend
npm run dev
```

On the master Mac, open [http://localhost:5173](http://localhost:5173). If that port is taken, Vite prints another one. Create a session. The dashboard shows a join URL and QR code that use this machine’s LAN address and the port you actually opened, such as `http://192.168.1.20:5173/join/...`.

Other devices must open **that** URL, not `localhost`. They need the same Wi-Fi. The page loads from the Vite port. API and WebSocket calls go to the same host on port **8000**. If macOS asks, allow incoming connections for both Node and Python.

If the detected IP is a VPN address, stop the coordinator and start it again with the Wi-Fi address:

```bash
SWARM_LAN_IP=192.168.1.20 uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Then click **New join link** so the QR code picks up the new address.

API docs: [http://localhost:8000/docs](http://localhost:8000/docs).

## Try it

1. Create a session and start it.
2. Open the join link on another device (or another browser on this Mac).
3. Read the consent text, check the box, and choose **Join as Worker**.
4. The master **Worker Fleet** shows that device: socket, heartbeat, logical processors, memory hint, and benchmark.
5. On the worker page, use **Pause computing** and **Leave session**. The fleet status follows.
6. In **Job Management**, create a hash-chain job. An active, unpaused worker claims ranges, and **Analytics** fills in only after real tasks finish.

The master token stays in this browser’s local storage. Worker credentials stay in the tab’s session storage.

## Tests

```bash
cd /Users/AnanyasMac/Desktop/ComputeLink
source .venv/bin/activate
python backend/test_flow.py
```

The suite covers join-token scope and expiry, heartbeat timeout, pause, verified and rejected results, stale attempts, lease recovery, leave, payload size, and the JavaScript/Python hash-chain match.

## HTTP API

| Action | Method and path |
| --- | --- |
| Health | `GET /api/health` |
| LAN config | `GET /api/config` |
| Settings | `GET /api/settings` |
| Create session | `POST /api/sessions` |
| Session details | `GET /api/sessions/{id}` plus `X-Master-Token` |
| Start / stop | `POST /api/sessions/{id}/start` and `/stop` |
| Rotate join link | `POST /api/sessions/{id}/join-token` |
| Join preview | `GET /api/sessions/{id}/join-info` plus `X-Join-Token` |
| Join | `POST /api/sessions/{id}/join` |
| Workers | `GET /api/sessions/{id}/workers` |
| Heartbeat | `POST /api/workers/{id}/heartbeat` plus `X-Worker-Token` |
| Capabilities | `POST /api/workers/{id}/capabilities` |
| Pause / resume / leave | `POST /api/workers/{id}/pause`, `/resume`, `/leave` |
| Update settings | `PUT /api/sessions/{id}/settings` |
| Create / list jobs | `POST` and `GET /api/sessions/{id}/jobs` |
| One job | `GET /api/jobs/{id}` |
| List / one task | `GET /api/sessions/{id}/tasks`, `GET /api/tasks/{id}` |
| Claim | `POST /api/sessions/{id}/tasks/claim` plus `X-Worker-Id` and `X-Worker-Token` |
| Progress / result / release | `POST /api/tasks/{id}/progress`, `/result`, `/release` |
| Requeue | `POST /api/tasks/{id}/requeue` |
| Recover leases | `POST /api/sessions/{id}/recover` |
| Tile pixels | `GET /api/jobs/{id}/tiles` |
| Test disconnect | `POST /api/sessions/{id}/test-disconnect` with `{worker_id}` |
| Events | `GET /api/sessions/{id}/events` |
| Live updates | WebSocket `/ws/{id}`, first message is `{role, master_token}` or `{role, worker_id, worker_token}` |

Most request bodies are limited to 64 KB. A task result may be up to 400 KB so a Mandelbrot tile can carry its pixels. Join links expire (default 12 hours) and only work for the session that issued them.

## Multi-device Mandelbrot demo

1. Start the coordinator and the dashboard with the commands above. Allow Node and Python through the macOS firewall.
2. On the master computer, open the dashboard, create a session, and press Start.
3. On each other device, open the join link or scan the QR code. Confirm the consent checkbox and join. Four browsers can join the same session. `localhost` only works on the master computer.
4. In Job Management, start a Mandelbrot job. The demo defaults are 480×360, zoom 1, 80 iterations, and 12 tiles. A 4000×4000 image fits in 100 tiles; each tile must stay within 160,000 pixels.
5. Each worker calculates its own tile in a Web Worker and sends the pixels back. The job card paints those pixels and can download a PNG. The coordinator checks the checksum and a sample of pixels. It does not draw the image itself.
6. To show recovery, either close one worker tab or use **Simulate Worker Disconnect** on Failure Recovery. That button is a test operation. Completed tiles stay completed. Unfinished tiles return to the queue, and another browser can claim them.
7. The event feed records assignment, completion, disconnect, lease expiry, requeue, and reassignment. Analytics shows measured task times and how long tasks waited to be assigned. **Measure local baseline** on the job card times the same parameters in the master browser. Distributed wall time includes waiting and network transfer, so it is not always shorter.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `SWARM_LAN_IP` | auto-detected | Address embedded in join links. Set this if detection picks a VPN interface. |
| `SWARM_FRONTEND_PORT` | `5173` | Port stored on the server URL. The dashboard replaces it with the port the page is actually open on. |
| `SWARM_BACKEND_PORT` | `8000` | Shown in Settings. Must match the uvicorn port. |
| `VITE_BACKEND_PORT` | `8000` | Port the browser uses for API and WebSocket calls. |
| `SWARM_DB` | `backend/data/swarm.db` | SQLite file |

Deleting `backend/data/swarm.db` resets local data. Run uvicorn with one worker process.

## Scheduler

The **AI Scheduler** page describes the current policy: eager claim. The optional prediction service can recommend a worker and explain the heuristic. That recommendation is labeled as not applied. A trained model appears only after `POST /v1/train` succeeds. Benchmark, task time, and reliability figures on the same page are measured.
