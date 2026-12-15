#!/usr/bin/env bash
# Isolated TiDB Cloud Flyway runner.
# Reads ONLY explicitly exported environment variables.
# Never sources backend-java/.env or any dotenv file.
#
# Usage (from this directory):
#   ./run.sh dry-run
#   ./run.sh info
#   ./run.sh repair
#   ./run.sh migrate
#
# Required exports before any action:
#   DB_HOST      (must end with .tidbcloud.com)
#   DB_PORT      (must be 4000)
#   DB_NAME
#   DB_USERNAME
#   DB_PASSWORD
#   DB_SSL_MODE  (must be VERIFY_IDENTITY)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION_DIR="$(cd "${SCRIPT_DIR}/../src/main/resources/db/migration" && pwd)"
FLYWAY_VERSION="11.7.2"
MVNW="${SCRIPT_DIR}/../mvnw"
ACTION="${1:-}"

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

is_private_or_local_host() {
  local host="$1"
  local lower
  lower="$(printf '%s' "$host" | tr '[:upper:]' '[:lower:]')"

  case "$lower" in
    localhost|localhost.*|127.0.0.1|0.0.0.0|::1|*.local|*.internal|*.lan|*.home)
      return 0
      ;;
  esac

  if [[ "$lower" =~ ^127\. ]]; then
    return 0
  fi
  if [[ "$lower" =~ ^10\. ]]; then
    return 0
  fi
  if [[ "$lower" =~ ^192\.168\. ]]; then
    return 0
  fi
  if [[ "$lower" =~ ^172\.(1[6-9]|2[0-9]|3[0-1])\. ]]; then
    return 0
  fi
  if [[ "$lower" =~ ^169\.254\. ]]; then
    return 0
  fi

  return 1
}

validate_env() {
  : "${DB_HOST:?DB_HOST is required}"
  : "${DB_PORT:?DB_PORT is required}"
  : "${DB_NAME:?DB_NAME is required}"
  : "${DB_USERNAME:?DB_USERNAME is required}"
  : "${DB_PASSWORD:?DB_PASSWORD is required}"
  : "${DB_SSL_MODE:?DB_SSL_MODE is required}"

  [[ -n "$DB_HOST" ]] || fail "DB_HOST is empty"
  [[ -n "$DB_NAME" ]] || fail "DB_NAME is empty"
  [[ -n "$DB_USERNAME" ]] || fail "DB_USERNAME is empty"
  [[ -n "$DB_PASSWORD" ]] || fail "DB_PASSWORD is empty"

  [[ "$DB_PORT" == "4000" ]] || fail "DB_PORT must be 4000 (got: ${DB_PORT})"
  [[ "$DB_SSL_MODE" == "VERIFY_IDENTITY" ]] || fail "DB_SSL_MODE must be VERIFY_IDENTITY (got: ${DB_SSL_MODE})"

  local host_lower
  host_lower="$(printf '%s' "$DB_HOST" | tr '[:upper:]' '[:lower:]')"

  if is_private_or_local_host "$host_lower"; then
    fail "DB_HOST rejects localhost/private/local hostnames (got: ${DB_HOST})"
  fi

  if [[ "$host_lower" == *":"* ]] || [[ "$host_lower" == *"/"* ]] || [[ "$host_lower" == *"@"* ]]; then
    fail "DB_HOST must be a bare hostname ending in .tidbcloud.com"
  fi
  if [[ "$host_lower" != *.tidbcloud.com ]]; then
    fail "DB_HOST must end with .tidbcloud.com (got: ${DB_HOST})"
  fi
  if [[ "$host_lower" == "tidbcloud.com" ]] || [[ "$host_lower" == ".tidbcloud.com" ]]; then
    fail "DB_HOST must be a subdomain of tidbcloud.com"
  fi

  [[ -d "$MIGRATION_DIR" ]] || fail "Migration directory missing: ${MIGRATION_DIR}"
  [[ -x "$MVNW" ]] || fail "Maven wrapper missing or not executable: ${MVNW}"
}

jdbc_url() {
  printf 'jdbc:mysql://%s:%s/%s?sslMode=VERIFY_IDENTITY&serverTimezone=UTC' \
    "$DB_HOST" "$DB_PORT" "$DB_NAME"
}

print_dry_run() {
  validate_env
  echo "flyway.version=${FLYWAY_VERSION}"
  echo "db.host=${DB_HOST}"
  echo "db.port=${DB_PORT}"
  echo "db.name=${DB_NAME}"
  echo "db.sslMode=VERIFY_IDENTITY"
  echo "migration.dir=${MIGRATION_DIR}"
  echo "jdbc.url.redacted=jdbc:mysql://${DB_HOST}:${DB_PORT}/${DB_NAME}?sslMode=VERIFY_IDENTITY&serverTimezone=UTC"
  echo "credentials=REDACTED"
}

run_flyway() {
  local goal="$1"
  validate_env
  local url
  url="$(jdbc_url)"

  cd "$SCRIPT_DIR"
  exec "$MVNW" -f "${SCRIPT_DIR}/pom.xml" -q \
    "-Dflyway.url=${url}" \
    "-Dflyway.user=${DB_USERNAME}" \
    "-Dflyway.password=${DB_PASSWORD}" \
    "-Dmigration.dir=${MIGRATION_DIR}" \
    "org.flywaydb:flyway-maven-plugin:${FLYWAY_VERSION}:${goal}"
}

case "$ACTION" in
  dry-run|validate-env)
    print_dry_run
    ;;
  info)
    # Read-only schema history report. Does not repair, migrate, validate, or clean.
    run_flyway info
    ;;
  repair)
    run_flyway repair
    ;;
  migrate)
    run_flyway migrate
    ;;
  "")
    fail "Usage: $0 dry-run | info | repair | migrate"
    ;;
  *)
    fail "Unknown action '${ACTION}'. Use: dry-run | info | repair | migrate"
    ;;
esac
