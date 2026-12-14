package com.computelink.repository;

import com.computelink.domain.JobGrant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobGrantRepository extends JpaRepository<JobGrant, String> {

    Optional<JobGrant> findByJob_IdAndWorker_Id(String jobId, String workerId);

    List<JobGrant> findByWorker_Id(String workerId);
}
