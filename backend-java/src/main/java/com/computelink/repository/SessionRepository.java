package com.computelink.repository;

import com.computelink.domain.Session;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SessionRepository extends JpaRepository<Session, String> {

    Optional<Session> findByJoinTokenHash(String joinTokenHash);
}
