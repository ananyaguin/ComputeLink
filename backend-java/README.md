# ComputeLink Java coordinator

This module is the Java coordinator. It listens on port **8080** and owns sessions, workers, jobs, tasks, leases, results, and failure recovery in MySQL. The React app still calls the Python coordinator on port 8000. The prediction service on port 8001 is unchanged. This process does not read `backend/data/swarm.db`.

Flyway applies `src/main/resources/db/migration` to `computelink_db` on startup. `V1` creates the eight coordinator tables. `V2` adds the settings row. Hibernate `ddl-auto` stays `none`. A background sweep requeues expired leases every 2 seconds. Tests turn that sweep off and call recovery explicitly.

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
| `DB_SSL_MODE` | `VERIFY_IDENTITY` | Connector/J `sslMode`. Use `DISABLED` for local MySQL without TLS; `VERIFY_IDENTITY` for TiDB Cloud / production. |
| `DB_USE_SSL` | unused | Legacy name retained; not applied to the JDBC URL. |
| `DB_REQUIRE_SSL` | unused | Legacy name retained; not applied to the JDBC URL. |

Hibernate `ddl-auto` is `none`. Flyway creates the coordinator tables. JPA entities map those tables and do not change them. A failed MySQL connection stops startup. The process does not switch to SQLite or H2.

Master routes use `X-Master-Token`. Workers use `X-Worker-Token`, and claims also send `X-Worker-Id`. Join routes use the session join token. Tokens are stored as SHA-256 hashes. OpenAPI is served at `/swagger-ui.html` and `/v3/api-docs`. Real-time updates use `ws://host:8080/ws/{sessionId}` and require a first JSON auth message. CORS allows localhost and private LAN origins.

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

Persistence and workflow tests run against `computelink_db` when `DB_USERNAME` and `DB_PASSWORD` are set. Without those variables they are skipped, which is not a live database check.

```bash
cd backend-java
set -a
source .env
set +a
export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
./mvnw test
```
