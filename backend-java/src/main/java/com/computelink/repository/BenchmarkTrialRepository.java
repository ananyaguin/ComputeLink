package com.computelink.repository;

import com.computelink.domain.BenchmarkTrial;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BenchmarkTrialRepository extends JpaRepository<BenchmarkTrial, String> {

    List<BenchmarkTrial> findBySession_IdOrderByCreatedAtDesc(String sessionId);
}
