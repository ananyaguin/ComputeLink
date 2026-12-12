package com.computelink.domain;

import com.computelink.repository.EventLogRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.SessionRepository;
import com.computelink.repository.TaskAttemptRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.TaskResultRepository;
import com.computelink.repository.WorkerRepository;
import com.computelink.repository.WorkerTelemetryRepository;
import jakarta.persistence.EntityManager;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class CoordinatorPersistenceTest {

    private static final long UNSIGNED_SEED = 3_000_000_000L;
    private static final long UNSIGNED_CHECKSUM = 4_000_000_000L;
    private static final int PAYLOAD_CHARS = 70_000;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private Flyway flyway;

    @Autowired
    private SessionRepository sessions;

    @Autowired
    private WorkerRepository workers;

    @Autowired
    private JobRepository jobs;

    @Autowired
    private TaskRepository tasks;

    @Autowired
    private TaskAttemptRepository attempts;

    @Autowired
    private TaskResultRepository results;

    @Autowired
    private WorkerTelemetryRepository telemetry;

    @Autowired
    private EventLogRepository events;

    @Test
    void persistsCoordinatorRowsAndReadsThemBack() {
        assertEquals(0, flyway.migrate().migrationsExecuted);

        LocalDateTime createdAt = utc(0);
        Session session = new Session();
        session.setId(id());
        session.setName("persistence");
        session.setDescription("jpa");
        session.setStatus(Session.ACTIVE);
        session.setJoinTokenHash("a".repeat(64));
        session.setJoinTokenExpiresAt(utc(3600));
        session.setMasterTokenHash("b".repeat(64));
        session.setCreatedAt(createdAt);
        session.setStartedAt(createdAt);
        sessions.save(session);

        Worker worker = new Worker();
        worker.setId(id());
        worker.setSession(session);
        worker.setDisplayName("browser-1");
        worker.setPaused(false);
        worker.setConnected(true);
        worker.setWorkerTokenHash("c".repeat(64));
        worker.setLastSeenAt(createdAt);
        worker.setJoinedAt(createdAt);
        worker.setUserAgent("test-agent");
        worker.setBrowser("test");
        worker.setDeviceType("desktop");
        worker.setHardwareConcurrency(8);
        worker.setDeviceMemoryGb(16.0);
        worker.setBenchmarkMs(12.5);
        workers.save(worker);

        Job job = new Job();
        job.setId(id());
        job.setSession(session);
        job.setName("hash");
        job.setKind("hash_chain");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(2);
        job.setChunkSize(1);
        job.setSeed(UNSIGNED_SEED);
        job.setParamsJson("{\"kind\":\"hash_chain\"}");
        job.setCreatedAt(createdAt);
        jobs.save(job);

        Task first = task(job, 0, createdAt, Task.PENDING);
        Task second = task(job, 1, utc(1), Task.PENDING);
        tasks.save(first);
        tasks.save(second);

        Task claimed = tasks.findFirstByJob_Session_IdAndStatusInOrderByCreatedAtAscStartUnitAsc(
                session.getId(),
                List.of(Task.PENDING, Task.REQUEUED)
        ).orElseThrow();
        assertEquals(first.getId(), claimed.getId());

        LocalDateTime leaseExpiresAt = utc(45);
        first.setStatus(Task.ASSIGNED);
        first.setAssignedWorker(worker);
        first.setAttemptNumber(1);
        first.setLeaseToken("lease-token");
        first.setLeaseExpiresAt(leaseExpiresAt);
        first.setStartedAt(createdAt);
        tasks.save(first);

        TaskAttempt attempt = new TaskAttempt();
        attempt.setId(id());
        attempt.setTask(first);
        attempt.setWorker(worker);
        attempt.setAttemptNumber(1);
        attempt.setLeaseToken("lease-token");
        attempt.setStatus(TaskAttempt.ASSIGNED);
        attempt.setStartedAt(createdAt);
        attempts.save(attempt);

        TaskResult result = new TaskResult();
        result.setId(id());
        result.setTask(first);
        result.setAttempt(attempt);
        result.setValue(UNSIGNED_CHECKSUM);
        result.setElapsedMs(9.5);
        result.setValid(true);
        result.setPayload("x".repeat(PAYLOAD_CHARS));
        result.setCreatedAt(utc(2));
        results.save(result);
        first.setResultId(result.getId());
        tasks.save(first);

        WorkerTelemetry sample = new WorkerTelemetry();
        sample.setWorker(worker);
        sample.setHardwareConcurrency(8);
        sample.setBenchmarkMs(12.5);
        sample.setNote("join");
        sample.setRecordedAt(createdAt);
        telemetry.save(sample);

        EventLog event = new EventLog();
        event.setSession(session);
        event.setLevel(EventLog.INFO);
        event.setKind("task.assigned");
        event.setMessage("assigned");
        event.setCreatedAt(createdAt);
        events.save(event);

        entityManager.flush();
        entityManager.clear();

        Session storedSession = sessions.findById(session.getId()).orElseThrow();
        assertEquals(Session.ACTIVE, storedSession.getStatus());
        assertEquals(createdAt, storedSession.getCreatedAt());

        Worker storedWorker = workers.findById(worker.getId()).orElseThrow();
        assertEquals(session.getId(), storedWorker.getSession().getId());
        assertFalse(storedWorker.isPaused());
        assertEquals(8, storedWorker.getHardwareConcurrency());

        Job storedJob = jobs.findById(job.getId()).orElseThrow();
        assertEquals(session.getId(), storedJob.getSession().getId());
        assertEquals(UNSIGNED_SEED, storedJob.getSeed());
        assertEquals("{\"kind\":\"hash_chain\"}", storedJob.getParamsJson());

        Task storedTask = tasks.findById(first.getId()).orElseThrow();
        assertEquals(job.getId(), storedTask.getJob().getId());
        assertEquals(worker.getId(), storedTask.getAssignedWorker().getId());
        assertEquals(result.getId(), storedTask.getResultId());
        assertEquals(leaseExpiresAt, storedTask.getLeaseExpiresAt());

        TaskAttempt storedAttempt = attempts.findByTask_IdAndAttemptNumber(first.getId(), 1).orElseThrow();
        assertEquals(worker.getId(), storedAttempt.getWorker().getId());

        TaskResult storedResult = results.findById(result.getId()).orElseThrow();
        assertEquals(first.getId(), storedResult.getTask().getId());
        assertEquals(attempt.getId(), storedResult.getAttempt().getId());
        assertEquals(UNSIGNED_CHECKSUM, storedResult.getValue());
        assertTrue(storedResult.isValid());
        assertEquals(PAYLOAD_CHARS, storedResult.getPayload().length());

        assertNotNull(telemetry.findById(sample.getId()).orElseThrow().getId());
        assertEquals(1, workers.countBySession_Id(session.getId()));
        assertEquals(1, jobs.countBySession_Id(session.getId()));
        assertEquals(1, tasks.countByAssignedWorker_IdAndStatusIn(worker.getId(), List.of(Task.ASSIGNED, Task.RUNNING)));
        assertEquals(2, tasks.findByJob_IdOrderByStartUnitAsc(job.getId()).size());
        assertEquals(1, tasks.findByStatusInAndLeaseExpiresAtBefore(List.of(Task.ASSIGNED), utc(120)).stream()
                .filter(row -> row.getId().equals(first.getId()))
                .count());
        assertEquals(1, attempts.findByTask_IdInOrderByAttemptNumberAsc(List.of(first.getId())).size());
        assertEquals(1, results.findByAttempt_IdIn(List.of(attempt.getId())).size());
        assertEquals(1, events.findBySession_IdOrderByIdDesc(session.getId(), PageRequest.of(0, 200)).size());
        assertTrue(workers.findByLeftAtIsNull().stream().anyMatch(row -> row.getId().equals(worker.getId())));
    }

    private static Task task(Job job, int unit, LocalDateTime createdAt, String status) {
        Task task = new Task();
        task.setId(id());
        task.setJob(job);
        task.setStatus(status);
        task.setStartUnit(unit);
        task.setEndUnit(unit + 1);
        task.setCreatedAt(createdAt);
        return task;
    }

    private static String id() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private static LocalDateTime utc(int plusSeconds) {
        return LocalDateTime.now(ZoneOffset.UTC).plusSeconds(plusSeconds).truncatedTo(ChronoUnit.MILLIS);
    }
}
