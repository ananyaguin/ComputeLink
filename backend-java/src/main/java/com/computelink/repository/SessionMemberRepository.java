package com.computelink.repository;

import com.computelink.domain.SessionMember;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SessionMemberRepository extends JpaRepository<SessionMember, String> {

    Optional<SessionMember> findBySession_IdAndUser_Id(String sessionId, String userId);

    List<SessionMember> findByUser_IdOrderByCreatedAtAsc(String userId);

    List<SessionMember> findBySession_IdOrderByCreatedAtAsc(String sessionId);

    Optional<SessionMember> findFirstByWorkerIdAndRemovedAtIsNull(String workerId);
}
