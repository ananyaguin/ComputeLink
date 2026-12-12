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
| WebGPU | Partial | Used only for ranges that stay exact in 32-bit float, and only if the GPU sum equals the CPU sum. Otherwise CPU |
| Owner and contributor screens | Implemented, not fully tested in the browser this session | Landing sections, a session topology from real workers and tasks, task filters, and contributor GPU and background switches |
| Two physical devices | Not implemented this session | Concurrent claim is covered by `ClaimRaceTest`. A new two-browser run was not repeated |
| Object storage for large checkpoints | Not implemented | Checkpoints are small integers in MySQL |
| Production deployment proof | Not implemented | Compose file exists. It was not started here |
