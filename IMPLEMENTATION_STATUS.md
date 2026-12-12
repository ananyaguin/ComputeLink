# Implementation status

Statuses match the product report: implemented and tested, implemented but not fully tested, partial, blocked, or not implemented.

| Area | Status | Evidence |
| --- | --- | --- |
| Accounts, invitations, session lifecycle, worker join | Implemented and tested | Existing backend suite plus account tests |
| Hash chain and Mandelbrot | Implemented and tested | Existing coordinator tests |
| Sum of squares workload | Implemented and tested | `TileMathTest`, `SumSquaresFlowTest` |
| Portable integer checkpoints | Implemented and tested | Sum of squares and hash chain restore a checked integer on the next claim. A Mandelbrot row checksum is stored and the tile restarts |
| Duplicate result replay | Implemented and tested | A second submit of a finished task is 409 and does not replace the accepted value. The offline queue drops that item |
| Measured scheduling rows | Implemented, not fully tested | Rows are stored on each result. Training from Java requires 24 rows and a running prediction service |
| AI model | Implemented and tested in Python | Linear regression and gradient boosting are compared on the same holdout. The lower error is kept, with linear preferred on a tie. Synthetic rows stay labeled |
| Java fallback when Python is down | Implemented and tested | Existing scheduler tests and `AiAdvisor` |
| Offline result queue | Implemented, not fully tested | IndexedDB outbox. Replay uses the same result API. Not exercised in a browser disconnect this session |
| WebGPU | Implemented and tested on this browser for one leased range | Range 0–64 ran in the product worker with engine `webgpu`. Java accepted 85344. CPU remains the fallback. Not a speed measurement |
| Owner and contributor screens | Implemented, landing checked in the browser | Shared cards, a non-interactive network backdrop, loading skeletons, and an error toast. The landing page on port 5174 showed the new sections. Owner tabs besides the landing were not clicked through |
| Two worker identities | Implemented and tested on one machine | `TwoWorkerResultTest` plus a live session where workers `6c0a78a7` and `949b8da5` received tasks `a158640f` and `9c492fa2`. Not two physical devices |
| Coordinator process restart | Implemented and tested | The Java process on port 8080 was killed after one result was stored and one task was still assigned. After restart the completed task stayed completed. After the lease expired, recover requeued the other task |
| Object storage for large checkpoints | Not implemented | Checkpoints are small integers in MySQL |
| Production deployment proof | Not implemented | Compose file exists. It was not started here |
