# ComputeLink Java coordinator foundation

This module is the Java coordinator foundation. It listens on port **8080**. The Python coordinator on port 8000 and the prediction service on port 8001 are unchanged. This process does not read `backend/data/swarm.db`.

Flyway applies `src/main/resources/db/migration` to `computelink_db` on startup. Hibernate `ddl-auto` stays `none`.

| Piece | Version |
| --- | --- |
| Java | 21 |
| Spring Boot | 3.5.16 |
| Maven | 3.9.16, via the wrapper |

Spring Boot 3.5.16 is the last open-source 3.5 release.

## Prerequisites

- JDK 21. This checkout has Temurin at `/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home`. The `java` command on this Mac may point at JDK 24, so set `JAVA_HOME` to the JDK 21 home before building.
- MySQL 8, with an empty database named `computelink_db`.

Create the database in the MySQL client:

```sql
CREATE DATABASE computelink_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Create a user for the application and grant it access to that database. Put the username and password in the environment, not in source control.

## Environment variables

Copy the example and edit it locally. `.env` is gitignored. The application reads the process environment. It does not load `.env` by itself.

```bash
cp .env.example .env
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB_HOST` | `localhost` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_NAME` | `computelink_db` | Database name |
| `DB_USERNAME` | none | Required. Startup stops when this is blank. |
| `DB_PASSWORD` | none | Required for a password-protected account. Never commit the real value. |

Hibernate `ddl-auto` is `none`. Flyway creates the coordinator tables. JPA entities map those tables and do not change them. `POST /api/sessions` creates a session in MySQL. A failed MySQL connection stops startup. The process does not switch to SQLite or H2.

Load the variables into the shell, then start the app:

```bash
cd backend-java
set -a
source .env
set +a
export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
./mvnw spring-boot:run
```

## Health

Application health:

```text
GET http://127.0.0.1:8080/api/health
```

```json
{"ok": true}
```

Actuator exposes `health` and `info` only:

```text
GET http://127.0.0.1:8080/actuator/health
GET http://127.0.0.1:8080/actuator/info
```

The environment and configuration-property endpoints are not exposed.

## Tests

The default suite does not need a running MySQL server. It checks `/api/health`, validation errors, and the startup connection check with stand-ins.

```bash
cd backend-java
export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
./mvnw test
```

`ComputeLinkApplicationTest` starts the full application against MySQL. It runs only when `DB_USERNAME` is set and `DB_PASSWORD` is present in the environment. Without those variables the test is skipped, which is not a live database check.
