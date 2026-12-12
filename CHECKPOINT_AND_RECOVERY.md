# Checkpoints and recovery

Sum of squares is the checkpoint-capable workload. The state is the next integer index and the exact prefix sum. Java stores it in `task_checkpoints` only when the prefix equals its own sum from the task start to that index. A mismatched prefix is rejected and not stored. The hash is SHA-256 of `start:step:sum`.

On the next claim, Java sends the latest checkpoint only if that recompute and hash still match. Otherwise the worker starts at the beginning of the range. Hash chain and Mandelbrot tasks have no portable checkpoint.

A coordinator restart does not delete accepted results. Leases that are already expired are requeued by the existing sweep. This session did not kill the process as a separate recovery drill after the new tables were added. The sweep behavior is the one already covered by the coordinator recovery tests.

Checkpoints are small, so they stay in MySQL. There is no object-storage bucket.
