# Implementation status

Statuses match the product report: implemented and tested, implemented but not fully tested, partial, blocked, or not implemented.

| Area | Status | Evidence |
| --- | --- | --- |
| Accounts, invitations, session lifecycle, worker join | Implemented and tested | Existing backend suite plus account tests |
| Hash chain and Mandelbrot | Implemented and tested | Existing coordinator tests |
| Sum of squares workload | Implemented and tested | `TileMathTest`, `SumSquaresFlowTest` |
| Portable integer checkpoints | Implemented and tested | Checkpoint accepted only when the prefix matches the closed-form loop; a bad prefix returns 409 |
| Duplicate result replay | Implemented and tested | A second submit of a finished task is 409 and does not replace the accepted value. The offline queue drops that item |
| Measured scheduling rows | Implemented, not fully tested | Rows are stored on each result. Training from Java requires 24 rows and a running prediction service |
| AI model | Implemented and tested in Python | Linear regression and logistic regression. Synthetic training is labeled `data_source=synthetic` |
| Java fallback when Python is down | Implemented and tested | Existing scheduler tests and `AiAdvisor` |
| Offline result queue | Implemented, not fully tested | IndexedDB outbox. Replay uses the same result API. Not exercised in a browser disconnect this session |
| WebGPU | Partial | Used only for ranges that stay exact in 32-bit float, and only if the GPU sum equals the CPU sum. Otherwise CPU |
| Owner and contributor dashboards | Implemented and tested for accounts and invitations | Sum of squares, checkpoint, and offline text are wired. A full visual redesign of every screen was not done |
| Two physical devices | Not implemented this session | Concurrent claim is covered by `ClaimRaceTest`. A new two-browser run was not repeated |
| Object storage for large checkpoints | Not implemented | Checkpoints are small integers in MySQL |
| Production deployment proof | Not implemented | Compose file exists. It was not started here |
