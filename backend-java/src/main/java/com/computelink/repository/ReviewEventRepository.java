package com.computelink.repository;

import com.computelink.domain.ReviewEvent;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReviewEventRepository extends JpaRepository<ReviewEvent, String> {

    List<ReviewEvent> findBySubmission_IdOrderByCreatedAtAsc(String submissionId);
}
