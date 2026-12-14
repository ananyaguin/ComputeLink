package com.computelink.repository;

import com.computelink.domain.Submission;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SubmissionRepository extends JpaRepository<Submission, String> {

    List<Submission> findByJob_Session_IdOrderByCreatedAtDesc(String sessionId);

    List<Submission> findByWorker_IdOrderByCreatedAtDesc(String workerId);
}
