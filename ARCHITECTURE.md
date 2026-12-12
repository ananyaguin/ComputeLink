# Architecture

Java Spring Boot on port 8080 is the coordinator. It owns sessions, membership, invitations, task leases, and result acceptance. MySQL stores that state. Flyway applies schema changes.

React on port 5173 is the owner dashboard and the contributor page. Computation runs in a browser Web Worker, not on the UI thread. The worker only runs the built-in hash chain, Mandelbrot tile, and sum of squares. It does not download or execute uploaded scripts.

The Python service on port 8001 scores workers and can train a small tabular model. It does not assign tasks, issue leases, or accept results. If it is down, or its numbers fail Java's range checks, Java uses the eager or rule scheduler.

The Python app in `backend/` is the old reference coordinator on port 8000. It is not the live assigner.

A person can own one session and contribute to another. The master token controls the session. The user token identifies the account. The worker token only acts as that worker. An invitation token only opens the join page.
