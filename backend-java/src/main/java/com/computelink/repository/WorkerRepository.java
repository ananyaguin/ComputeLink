package com.computelink.repository;

import com.computelink.domain.Worker;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WorkerRepository extends JpaRepository<Worker, String> {

    List<Worker> findBySession_IdOrderByJoinedAtAsc(String sessionId);

    long countBySession_Id(String sessionId);

    long countBySession_IdAndLeftAtIsNull(String sessionId);

    List<Worker> findByLeftAtIsNull();

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from Worker w where w.id = :id")
    Optional<Worker> lockById(@Param("id") String id);
}
