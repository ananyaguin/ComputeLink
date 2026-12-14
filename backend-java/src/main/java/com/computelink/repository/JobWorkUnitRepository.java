package com.computelink.repository;

import com.computelink.domain.JobWorkUnit;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobWorkUnitRepository extends JpaRepository<JobWorkUnit, String> {
    List<JobWorkUnit> findByJob_IdOrderByUnitIndexAsc(String jobId);

    Optional<JobWorkUnit> findByJob_IdAndUnitIndex(String jobId, int unitIndex);

    long countByJob_IdAndStatus(String jobId, String status);

    Optional<JobWorkUnit> findBySubmissionId(String submissionId);
}
