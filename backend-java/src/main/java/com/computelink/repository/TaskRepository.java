package com.computelink.repository;

import com.computelink.domain.Task;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskRepository extends JpaRepository<Task, String> {

    List<Task> findByJob_IdOrderByStartUnitAsc(String jobId);

    List<Task> findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(String sessionId);

    List<Task> findByAssignedWorker_IdAndStatusIn(String workerId, Collection<String> statuses);

    long countByAssignedWorker_IdAndStatusIn(String workerId, Collection<String> statuses);

    Optional<Task> findFirstByJob_Session_IdAndStatusInOrderByCreatedAtAscStartUnitAsc(
            String sessionId,
            Collection<String> statuses
    );

    List<Task> findByStatusInAndLeaseExpiresAtBefore(Collection<String> statuses, LocalDateTime cutoff);
}
