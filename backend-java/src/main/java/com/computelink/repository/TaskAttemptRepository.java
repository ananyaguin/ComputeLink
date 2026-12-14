package com.computelink.repository;

import com.computelink.domain.TaskAttempt;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskAttemptRepository extends JpaRepository<TaskAttempt, String> {

    Optional<TaskAttempt> findByTask_IdAndAttemptNumber(String taskId, int attemptNumber);

    List<TaskAttempt> findByTask_IdInOrderByAttemptNumberAsc(Collection<String> taskIds);

    long countByWorker_IdAndStatus(String workerId, String status);

    List<TaskAttempt> findByWorker_IdOrderByStartedAtDesc(String workerId, Pageable pageable);
}
