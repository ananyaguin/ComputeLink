package com.computelink.repository;

import com.computelink.domain.WorkerTelemetry;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkerTelemetryRepository extends JpaRepository<WorkerTelemetry, Integer> {
}
