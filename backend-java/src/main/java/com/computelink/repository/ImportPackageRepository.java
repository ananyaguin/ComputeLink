package com.computelink.repository;

import com.computelink.domain.ImportPackage;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ImportPackageRepository extends JpaRepository<ImportPackage, String> {
    List<ImportPackage> findBySession_IdOrderByCreatedAtDesc(String sessionId);
}
