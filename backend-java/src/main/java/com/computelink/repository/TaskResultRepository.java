package com.computelink.repository;

import com.computelink.domain.TaskResult;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskResultRepository extends JpaRepository<TaskResult, String> {

    List<TaskResult> findByAttempt_IdIn(Collection<String> attemptIds);

    Optional<TaskResult> findFirstByAttempt_IdOrderByCreatedAtDesc(String attemptId);
}
