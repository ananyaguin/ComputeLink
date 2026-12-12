package com.computelink.repository;

import com.computelink.domain.TaskResult;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskResultRepository extends JpaRepository<TaskResult, String> {

    List<TaskResult> findByAttempt_IdIn(Collection<String> attemptIds);
}
