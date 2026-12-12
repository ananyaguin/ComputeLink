package com.computelink.repository;

import com.computelink.domain.UserToken;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserTokenRepository extends JpaRepository<UserToken, String> {

    Optional<UserToken> findByTokenHash(String tokenHash);
}
