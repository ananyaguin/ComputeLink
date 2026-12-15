package com.computelink.repository;

import com.computelink.domain.Submission;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SubmissionRepository extends JpaRepository<Submission, String> {

    List<Submission> findBySessionIdOrderByCreatedAtDesc(String sessionId);

    List<Submission> findByWorkerIdOrderByCreatedAtDesc(String workerId);

    List<Submission> findBySessionIdAndReviewStatusOrderByCreatedAtDesc(String sessionId, String reviewStatus);

    Optional<Submission> findByResultId(String resultId);

    Optional<Submission> findByAttemptId(String attemptId);

    Optional<Submission> findByTaskIdAndAttemptId(String taskId, String attemptId);

    long countBySessionIdAndReviewStatus(String sessionId, String reviewStatus);

    long countByWorkerIdAndReviewStatus(String workerId, String reviewStatus);
}
