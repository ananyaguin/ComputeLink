package com.computelink.repository;

import com.computelink.domain.EventLog;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EventLogRepository extends JpaRepository<EventLog, Integer> {

    List<EventLog> findBySession_IdOrderByIdDesc(String sessionId, Pageable pageable);
}
