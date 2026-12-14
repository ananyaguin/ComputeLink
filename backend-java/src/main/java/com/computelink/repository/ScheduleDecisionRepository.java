package com.computelink.repository;

import com.computelink.domain.ScheduleDecision;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScheduleDecisionRepository extends JpaRepository<ScheduleDecision, String> {

    List<ScheduleDecision> findBySession_IdOrderByCreatedAtDesc(String sessionId);
}
