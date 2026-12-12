# Distributed execution

A job is split into tasks. A worker heartbeats, then claims. Java locks the task, checks that the session is active and the worker is connected, not paused, and not removed, then issues a lease. Two claims cannot hold the same task: the claim path locks the row.

The worker runs the task in a Web Worker and posts progress, which extends the lease. The result is accepted only for the current attempt and lease. Hash chains are recomputed. Mandelbrot tiles are checked with a checksum and a pixel sample. Sum of squares is checked against the closed form `sum i^2 = (n-1)n(2n-1)/6`, then reduced to 32 bits.

If the lease expires, the worker leaves, or the worker is removed, the task returns to the queue until it has been tried five times. Pause on the session stops new claims. Completed results stay completed.

The contribution limit on the worker caps how many tasks that browser may hold. That limit is the resource budget the contributor sets. The browser does not report a true CPU percentage, and Java does not pool machine RAM.
