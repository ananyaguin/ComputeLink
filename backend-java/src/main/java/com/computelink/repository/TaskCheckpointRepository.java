package com.computelink.repository;

import com.computelink.domain.TaskCheckpoint;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TaskCheckpointRepository extends JpaRepository<TaskCheckpoint, String> {

    Optional<TaskCheckpoint> findFirstByTask_IdOrderByCreatedAtDesc(String taskId);
}
