# Offline execution

## What works offline

After a contributor has already claimed a lease from the coordinator:

| Workload | Continues offline | Checkpoint locally | Notes |
| --- | --- | --- | --- |
| `hash_chain` | Yes | Yes (IndexedDB + sync) | Resume from saved step/sum when reclaimed |
| `sum_squares` | Yes | Yes (IndexedDB + sync) | Same as hash chain; optional WebGPU only while online and GPU enabled |
| `mandelbrot` | Yes (in-progress tile) | Row checksum only | Interrupted tile **restarts** on reclaim; pixels are not restored |
| `record_review` | No new claims | Draft on coordinator | Human editing needs connectivity to load/submit |

## Behaviour

1. Cache the app shell via the service worker when registered.
2. Persist claimed task definitions and checkpoints in IndexedDB (`computelink-offline`).
3. Persist finished results in a durable outbox; drain with bounded retries when online.
4. `navigator.onLine` is only a hint. Heartbeats and claim/result HTTP responses decide real connectivity.
5. Duplicate submissions are rejected by lease/attempt validation on Java.
6. A new device cannot join a remote session without reaching the coordinator.

## What does not work offline

- Claiming a new task without coordinator reachability.
- Joining via QR / invite without network to the coordinator.
- Cross-device handoff without coordinator mediation.
- Treating WebGPU availability as offline GPU execution.

`shouldDropQueuedResult` is covered by `frontend/src/offline.test.ts`. A real network unplug was not automated.

## Manual unplug

1. Join an active session and wait until a task is shown.
2. Turn off Wi-Fi, or set the browser offline in the network panel.
3. Confirm the page stops asking for new tasks, and that an in-progress hash-chain or sum-of-squares task still moves.
4. Let it finish. Database `computelink-offline` should contain the result if the coordinator could not be reached. The contributor header shows pending sync count.
5. Turn the network back on. The page should send the queued result. If Java already accepted it, the queue entry is removed.
