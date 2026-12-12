# API

The live contract is also in the Springdoc UI on the Java process. These are the additions and the rules that matter.

Accounts: `POST /api/accounts`, `POST /api/accounts/login`, `POST /api/accounts/logout`, `GET /api/accounts/me`, `GET /api/accounts/sessions`. Passwords are BCrypt. Login tokens are random, stored as SHA-256, and expire after seven days. Account create and login are limited to 30 attempts per minute per client address.

Sessions: create, start, pause, resume, complete, stop, rotate the invitation. The master token is required for control. A user token records the owner at creation time and lists memberships.

Join: `GET /api/invitations/{token}` and `POST /api/sessions/{id}/join`. A user token requires `consent: true`. Contribution limit is 1–4.

Jobs: `kind` is `hash_chain`, `mandelbrot`, or `sum_squares`. Sum of squares needs `total_units` and `chunk_size`, and `total_units` cannot exceed 100000.

Tasks: claim, progress, result, release, requeue. `POST /api/tasks/{id}/checkpoint` with the worker token stores a sum-of-squares prefix. `POST /api/sessions/{id}/schedule/train` with the master token sends measured rows to the prediction service.

Workers cannot call master routes. Invitation tokens cannot call account routes.
