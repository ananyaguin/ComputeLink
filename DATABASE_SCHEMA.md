# Database

Flyway versions V1 through V7 are applied in order. Applied files are not edited.

V1 is the original coordinator tables: sessions, workers, jobs, tasks, attempts, results, events, telemetry.

V2 is the settings row. V3 indexes the invitation token hash. V4 adds users, login tokens, session membership, an optional session owner, a participant cap, and a worker contribution limit.

V5 adds `task_checkpoints` and `schedule_observations`. Checkpoints reference the task and the worker. Observations reference the session and store the task id, worker id, workload, unit count, elapsed time, optional benchmark, and whether the result was accepted. Existing rows were not deleted or rewritten.

V6 adds `account_attempt_windows`. The key is a SHA-256 of the client address, not the raw address. It counts account registration and login attempts for one minute.

V7 adds `workers.gpu_available`. It is false until the browser reports that WebGPU exists and the contributor has left the GPU attempt on. No task requires a GPU. A worker without it still receives sum-of-squares work and runs the CPU loop.
