package com.computelink.repository;

import com.computelink.domain.HumanDraft;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface HumanDraftRepository extends JpaRepository<HumanDraft, HumanDraft.Key> {

    Optional<HumanDraft> findByTaskIdAndWorkerId(String taskId, String workerId);
}
