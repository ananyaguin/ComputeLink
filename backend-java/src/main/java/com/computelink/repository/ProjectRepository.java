package com.computelink.repository;

import com.computelink.domain.Project;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProjectRepository extends JpaRepository<Project, String> {

    List<Project> findBySession_IdOrderByCreatedAtAsc(String sessionId);

    long countBySession_Id(String sessionId);
}
