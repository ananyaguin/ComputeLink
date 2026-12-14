package com.computelink.repository;

import com.computelink.domain.ReviewAction;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewActionRepository extends JpaRepository<ReviewAction, String> {

    List<ReviewAction> findBySubmissionIdOrderByCreatedAtAsc(String submissionId);
}
