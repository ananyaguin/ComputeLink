package com.computelink.repository;

import com.computelink.domain.Notice;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface NoticeRepository extends JpaRepository<Notice, Integer> {

    List<Notice> findTop30BySession_IdAndAudienceOrderByCreatedAtDesc(String sessionId, String audience);

    List<Notice> findTop30BySession_IdAndAudienceAndUserIdOrderByCreatedAtDesc(String sessionId, String audience, String userId);
}
