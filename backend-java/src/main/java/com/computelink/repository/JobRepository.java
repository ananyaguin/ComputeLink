package com.computelink.repository;

import com.computelink.domain.Job;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobRepository extends JpaRepository<Job, String> {

    List<Job> findBySession_IdOrderByCreatedAtDesc(String sessionId);

    long countBySession_Id(String sessionId);
}
