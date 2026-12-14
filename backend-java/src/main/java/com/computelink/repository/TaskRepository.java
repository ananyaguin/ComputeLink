package com.computelink.repository;

import com.computelink.domain.Task;
import jakarta.persistence.LockModeType;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TaskRepository extends JpaRepository<Task, String> {

    List<Task> findByJob_IdOrderByStartUnitAsc(String jobId);

    List<Task> findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(String sessionId);

    List<Task> findByAssignedWorker_IdAndStatusIn(String workerId, Collection<String> statuses);

    long countByAssignedWorker_IdAndStatusIn(String workerId, Collection<String> statuses);

    long countByJob_Session_IdAndStatus(String sessionId, String status);

    long countByJob_Session_IdAndStatusIn(String sessionId, Collection<String> statuses);

    Optional<Task> findFirstByJob_Session_IdAndStatusInOrderByCreatedAtAscStartUnitAsc(
            String sessionId,
            Collection<String> statuses
    );

    List<Task> findByStatusInAndLeaseExpiresAtBefore(Collection<String> statuses, LocalDateTime cutoff);

    @Query(value = """
            SELECT t.id FROM tasks t
            INNER JOIN jobs j ON j.id = t.job_id
            INNER JOIN job_grants g ON g.job_id = j.id AND g.worker_id = :workerId
            WHERE j.session_id = :sessionId
              AND t.status IN ('PENDING', 'REQUEUED')
              AND j.published = 1
              AND j.paused = 0
              AND g.started_at IS NOT NULL
              AND g.stopped_at IS NULL
              AND j.id NOT IN (:blocked)
            ORDER BY t.created_at, t.start_unit
            LIMIT 1
            FOR UPDATE
            """, nativeQuery = true)
    List<String> lockNextClaimableId(
            @Param("sessionId") String sessionId,
            @Param("workerId") String workerId,
            @Param("blocked") Collection<String> blocked
    );

    @Query(value = """
            SELECT t.id FROM tasks t
            INNER JOIN jobs j ON j.id = t.job_id
            INNER JOIN job_grants g ON g.job_id = j.id AND g.worker_id = :workerId
            WHERE j.session_id = :sessionId
              AND t.status IN ('PENDING', 'REQUEUED')
              AND j.published = 1
              AND j.paused = 0
              AND g.started_at IS NOT NULL
              AND g.stopped_at IS NULL
              AND j.id NOT IN (:blocked)
            ORDER BY (t.end_unit - t.start_unit), t.created_at, t.start_unit
            LIMIT 1
            FOR UPDATE
            """, nativeQuery = true)
    List<String> lockSmallestClaimableId(
            @Param("sessionId") String sessionId,
            @Param("workerId") String workerId,
            @Param("blocked") Collection<String> blocked
    );

    @Query(value = """
            SELECT t.id FROM tasks t
            INNER JOIN jobs j ON j.id = t.job_id
            INNER JOIN job_grants g ON g.job_id = j.id AND g.worker_id = :workerId
            WHERE j.session_id = :sessionId
              AND t.status IN ('PENDING', 'REQUEUED')
              AND j.published = 1
              AND j.paused = 0
              AND g.started_at IS NOT NULL
              AND g.stopped_at IS NULL
              AND j.id NOT IN (:blocked)
            ORDER BY (t.end_unit - t.start_unit) DESC, t.created_at, t.start_unit
            LIMIT 1
            FOR UPDATE
            """, nativeQuery = true)
    List<String> lockLargestClaimableId(
            @Param("sessionId") String sessionId,
            @Param("workerId") String workerId,
            @Param("blocked") Collection<String> blocked
    );

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Task t where t.id = :id")
    Optional<Task> lockById(@Param("id") String id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select t from Task t
            where t.assignedWorker.id = :workerId and t.status in ('ASSIGNED', 'RUNNING')
            order by t.id
            """)
    List<Task> lockLive(@Param("workerId") String workerId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select t from Task t
            where t.status in ('ASSIGNED', 'RUNNING')
              and t.leaseExpiresAt is not null
              and t.leaseExpiresAt < :now
            order by t.id
            """)
    List<Task> lockExpired(@Param("now") LocalDateTime now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Task t where t.job.id = :jobId order by t.id")
    List<Task> lockByJob(@Param("jobId") String jobId);
}
