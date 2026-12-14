# ComputeLink on Render

Blueprint: [`render.yaml`](render.yaml)

## Services

| Render name | Type | Role |
| --- | --- | --- |
| `computelink-frontend` | web (public HTTPS) | Nginx SPA + `/api` + `/ws` proxy |
| `computelink-java` | private | Spring Boot coordinator + Flyway |
| `computelink-ai` | private | FastAPI prediction service |
| `computelink-mysql` | private + disk | MySQL 8.4 data at `/var/lib/mysql` |

**Paid plan:** private services and disks usually need **Starter** (or higher). Do not create the Blueprint until you accept that cost.

## Secrets to set in the Render dashboard (`sync: false`)

| Variable | Service | Notes |
| --- | --- | --- |
| `MYSQL_USER` | mysql | Same as Java `DB_USERNAME` |
| `MYSQL_PASSWORD` | mysql | Same as Java `DB_PASSWORD` |
| `MYSQL_ROOT_PASSWORD` | mysql | Root only; keep private |
| `DB_USERNAME` | java | Matches `MYSQL_USER` |
| `DB_PASSWORD` | java | Matches `MYSQL_PASSWORD` |
| `COMPUTELINK_AI_TOKEN` | java (+ optional AI) | Shared optional token |
| `COMPUTELINK_PUBLIC_FRONTEND_URL` | java | `https://computelink-frontend-….onrender.com` after first deploy |
| `COMPUTELINK_CORS_ORIGINS` | java | Same public origin (optional if patterns cover it) |

Never put passwords in `VITE_*` build args.

## Request flow

```
Browser --HTTPS--> computelink-frontend (nginx)
                 |-- /api,/ws --> computelink-java:8080
computelink-java --> computelink-mysql:3306
computelink-java --> http://computelink-ai:8001
```

## Assets

Java writes uploads under `COMPUTELINK_ASSET_DIR=/var/computelink/assets` on a **5 GB disk**. Container filesystem alone is not durable.

## MySQL backup / restore

```bash
# Backup (from a machine that can reach the private network, or a one-off job)
mysqldump -h <mysql-host> -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" computelink_db > backup.sql

# Restore
mysql -h <mysql-host> -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" computelink_db < backup.sql
```

Disk snapshots are not a substitute for logical dumps. Freeing or deleting the MySQL service **destroys** the disk unless you have an external backup.

## Alternative: managed MySQL

If you prefer Aiven / PlanetScale / Railway / RDS instead of Docker MySQL on Render:

1. Create an external MySQL 8 instance.
2. Remove `computelink-mysql` from the Blueprint (or leave it unused).
3. Set Java `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`.
4. For TiDB Cloud / managed TLS, set `DB_SSL_MODE=VERIFY_IDENTITY` (app default when unset). Local or private MySQL without TLS: `DB_SSL_MODE=DISABLED`. Legacy `DB_USE_SSL` / `DB_REQUIRE_SSL` are not used in the JDBC URL.

## Local compose (unchanged)

`compose.yml` still uses service name `coordinator` and `JAVA_UPSTREAM=coordinator:8080`.

## Blueprint validation notes

Validated against https://render.com/schema/render.yaml.json:

- `dockerBuildArgs` is **not** a Blueprint field (`additionalProperties: false` on services). Vite defaults are in `frontend/Dockerfile` (`VITE_BACKEND_SAME_ORIGIN=1`).
- `healthCheckPath` is **web services only** (Blueprint docs). Removed from private services.
- Disks keep `name`, `mountPath`, and `sizeGB` (schema-required name + mountPath).

## Deploy order

1. Push this repo to GitHub.
2. Render → New → Blueprint → select repo → `render.yaml`.
3. Fill secret env vars; approve Starter if prompted.
4. Wait for mysql → java → ai → frontend.
5. Copy the frontend HTTPS URL into Java `COMPUTELINK_PUBLIC_FRONTEND_URL` and redeploy Java (or update env and restart).
6. Smoke-test join / claim / WebSocket / AI health.
