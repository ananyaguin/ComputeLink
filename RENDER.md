# ComputeLink on Render (free plan)

Blueprint: [`render.yaml`](render.yaml). Everything runs on free instances; the database is a free
TiDB Cloud cluster (MySQL compatible).

## Services

| Render name | Type | Role |
| --- | --- | --- |
| `computelink-frontend` | web, free | The site: Nginx SPA, proxies `/api` and `/ws` to Java over HTTPS |
| `computelink-java` | web, free | Spring Boot coordinator + Flyway migrations |
| `computelink-ai` | web, free | FastAPI prediction service, answers only callers with the shared token |
| TiDB Cloud cluster | external, free | MySQL-compatible database over TLS |

```
Browser --HTTPS--> computelink-frontend (nginx)
                    |-- /api, /ws --HTTPS--> computelink-java
computelink-java --TLS--> TiDB Cloud (port 4000)
computelink-java --HTTPS + X-Ai-Token--> computelink-ai
```

Free web services cannot receive private network traffic and cannot have disks, which is why the
services talk over their public HTTPS addresses.

## What the free plan costs you

- **Sleep:** a service with no traffic for 15 minutes stops; the next request wakes it in about a
  minute. Open the site a minute before a demo.
- **Hours:** free instances share 750 running hours a month per workspace. Sleeping services use none.
- **Uploads are not kept:** assets are written to the Java container's disk and disappear when it
  restarts or sleeps. Jobs and results in the database stay.
- **Memory:** 512 MB per service.

## Deploy

1. **Database.** Create a free cluster on [TiDB Cloud](https://tidbcloud.com). Open **Connect**,
   generate a password, and note host, port (4000) and user. Create the database
   `computelink_db` (SQL editor: `CREATE DATABASE computelink_db;`).
2. **Blueprint.** Render, New, Blueprint, choose this repo. Render reads `render.yaml` and asks for
   `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD` (from TiDB Cloud). Leave the URL variables empty for now.
3. **Wait** for the three services to build (Java takes the longest).
4. **Link them.** Each service's page shows its URL. Set, then save (each save redeploys):
   - `computelink-java`: `COMPUTELINK_AI_URL` = the AI URL, `COMPUTELINK_PUBLIC_FRONTEND_URL` and
     `COMPUTELINK_CORS_ORIGINS` = the frontend URL.
   - `computelink-frontend`: `JAVA_ORIGIN` = the Java URL.
5. **Check:** `https://<frontend>/api/health` returns the coordinator's health, and
   `https://<ai>/v1/health` returns ok.

`COMPUTELINK_AI_TOKEN` is generated once by Render in the `computelink-shared` environment group and
shared by Java and AI. Never put passwords in `VITE_*` build args.

## Local compose (unchanged)

`compose.yml` still uses service name `coordinator`; the frontend image proxies to
`http://$JAVA_UPSTREAM` (default `coordinator:8080`) when `JAVA_ORIGIN` is not set.

## Paid alternative

Private MySQL, Java and AI services with disks (Starter plan) are in the Blueprint at commit
`dec87fb`. They keep uploads and never sleep.

## Backup / restore

```bash
mysqldump -h <tidb-host> -P 4000 -u "$DB_USERNAME" -p --ssl-mode=VERIFY_IDENTITY computelink_db > backup.sql
mysql     -h <tidb-host> -P 4000 -u "$DB_USERNAME" -p --ssl-mode=VERIFY_IDENTITY computelink_db < backup.sql
```
