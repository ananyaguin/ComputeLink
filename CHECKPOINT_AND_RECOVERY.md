# Checkpoints and recovery

Hash chain and sum of squares store a portable integer state in `task_checkpoints`.

- Sum of squares: the next index and the exact prefix sum. Java accepts it only when that prefix matches its own sum.
- Hash chain: the next index and the 32-bit accumulator. Java accepts it only when it matches `hashChain(start, step, seed)`.
- The stored hash is SHA-256 of `start:step:value`.
- Each save increments `checkpoint_version` and may reference `previous_id` and `attempt_id`.

On the next claim, Java sends that state only when the recompute and hash still match. A bad or incompatible checkpoint is left unused and the worker starts at the beginning. A Mandelbrot checkpoint is the checksum of completed tile rows. Java stores it when the checksum matches, and does not send it back as a resume point. The tile is rendered again. Pixel buffers are not stored.

`HandoffCheckpointTest` covers a 100-unit hash-chain handoff: worker A checkpoints at 50, releases, worker B resumes from step 50, completes the range, and a stale result from A is rejected. That test is same-JVM two-worker simulation, not a physical phone handoff.

A second submit of a finished task is 409 and does not replace the accepted value.

A coordinator restart does not delete accepted results. Leases that are already expired are requeued by the existing sweep. This session did not leave a task in flight across a process kill. The sweep behavior is the one already covered by the coordinator recovery tests.

Checkpoints are small, so they stay in MySQL. There is no object-storage bucket.
