package com.computelink.repository;

import com.computelink.domain.ScheduleObservation;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScheduleObservationRepository extends JpaRepository<ScheduleObservation, String> {

    List<ScheduleObservation> findBySession_IdOrderByCreatedAtAsc(String sessionId);
}
