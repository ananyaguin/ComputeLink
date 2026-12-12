package com.computelink.db;

import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class SchemaMigrationTest {

    private static final List<String> TABLES = List.of(
            "sessions",
            "workers",
            "jobs",
            "tasks",
            "task_attempts",
            "task_results",
            "worker_telemetry",
            "event_logs"
    );

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private Flyway flyway;

    @Test
    void migrationCreatesTheCoordinatorTablesOnce() {
        assertEquals(0, flyway.migrate().migrationsExecuted);

        List<String> present = jdbc.queryForList(
                """
                SELECT table_name
                FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
                """,
                String.class
        );
        assertTrue(present.containsAll(TABLES));

        Integer applied = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM flyway_schema_history
                WHERE version = '1' AND success = 1 AND script = 'V1__create_coordinator_schema.sql'
                """,
                Integer.class
        );
        assertEquals(1, applied);

        assertForeignKey("workers", "session_id", "sessions");
        assertForeignKey("jobs", "session_id", "sessions");
        assertForeignKey("tasks", "job_id", "jobs");
        assertForeignKey("tasks", "assigned_worker_id", "workers");
        assertForeignKey("task_attempts", "task_id", "tasks");
        assertForeignKey("task_attempts", "worker_id", "workers");
        assertForeignKey("task_results", "task_id", "tasks");
        assertForeignKey("task_results", "attempt_id", "task_attempts");
        assertForeignKey("worker_telemetry", "worker_id", "workers");
        assertForeignKey("event_logs", "session_id", "sessions");

        assertIndex("tasks", "idx_tasks_job_status_created");
        assertIndex("tasks", "idx_tasks_status_lease");
        assertIndex("event_logs", "idx_event_logs_created_at");

        Map<String, Object> sessions = jdbc.queryForMap(
                """
                SELECT engine AS engine_name, table_collation AS collation_name
                FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_name = 'sessions'
                """
        );
        assertEquals("InnoDB", sessions.get("engine_name"));
        assertTrue(String.valueOf(sessions.get("collation_name")).startsWith("utf8mb4"));
    }

    private void assertForeignKey(String table, String column, String referenced) {
        Integer count = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM information_schema.key_column_usage
                WHERE table_schema = DATABASE()
                  AND table_name = ?
                  AND column_name = ?
                  AND referenced_table_name = ?
                """,
                Integer.class,
                table,
                column,
                referenced
        );
        assertEquals(1, count, table + "." + column);
    }

    private void assertIndex(String table, String indexName) {
        Integer count = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM information_schema.statistics
                WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
                """,
                Integer.class,
                table,
                indexName
        );
        assertTrue(count != null && count > 0, indexName);
    }
}
