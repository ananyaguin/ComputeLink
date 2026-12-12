package com.computelink.repository;

import com.computelink.domain.Worker;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkerRepository extends JpaRepository<Worker, String> {

    List<Worker> findBySession_IdOrderByJoinedAtAsc(String sessionId);

    long countBySession_Id(String sessionId);

    List<Worker> findByLeftAtIsNull();
}
