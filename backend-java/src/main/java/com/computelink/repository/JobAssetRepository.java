package com.computelink.repository;

import com.computelink.domain.JobAsset;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobAssetRepository extends JpaRepository<JobAsset, String> {

    Optional<JobAsset> findByIdAndSession_Id(String id, String sessionId);

    List<JobAsset> findByJob_IdOrderByCreatedAtAsc(String jobId);
}
