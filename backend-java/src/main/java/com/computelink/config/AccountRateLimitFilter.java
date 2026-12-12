package com.computelink.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(50)
public class AccountRateLimitFilter extends OncePerRequestFilter {

    // ponytail: one MySQL row per hashed address when a datasource exists. Slice tests have no database and are not limited.
    private static final long WINDOW_MS = 60_000;
    private final JdbcTemplate jdbc;
    private final int limit;

    public AccountRateLimitFilter(ObjectProvider<JdbcTemplate> jdbc, @Value("${computelink.account-rate-limit:30}") int limit) {
        this.jdbc = jdbc.getIfAvailable();
        this.limit = limit;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean accountWrite = "POST".equals(request.getMethod())
                && ("/api/accounts".equals(path) || "/api/accounts/login".equals(path));
        if (accountWrite && !allow(clientKey(request))) {
            response.setStatus(429);
            response.setContentType("application/json");
            response.getWriter().write(
                    "{\"status\":429,\"error\":\"Too Many Requests\",\"message\":\"too many account attempts\",\"detail\":\"too many account attempts\"}"
            );
            return;
        }
        chain.doFilter(request, response);
    }

    private boolean allow(String key) {
        if (jdbc == null) {
            return true;
        }
        long now = System.currentTimeMillis();
        try {
            jdbc.update(
                    """
                    INSERT INTO account_attempt_windows (client_key, window_start_ms, hits)
                    VALUES (?, ?, 1)
                    ON DUPLICATE KEY UPDATE
                      hits = IF(? - window_start_ms >= ?, 1, hits + 1),
                      window_start_ms = IF(? - window_start_ms >= ?, ?, window_start_ms)
                    """,
                    key,
                    now,
                    now,
                    WINDOW_MS,
                    now,
                    WINDOW_MS,
                    now
            );
            Integer hits = jdbc.queryForObject(
                    "SELECT hits FROM account_attempt_windows WHERE client_key = ?",
                    Integer.class,
                    key
            );
            return hits != null && hits <= limit;
        } catch (DataAccessException exception) {
            return true;
        }
    }

    private static String clientKey(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        String raw;
        if (forwarded != null && !forwarded.isBlank()) {
            raw = forwarded.split(",")[0].trim();
        } else {
            raw = request.getRemoteAddr() == null ? "unknown" : request.getRemoteAddr();
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte value : digest) {
                hex.append(String.format("%02x", value));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException exception) {
            return "unknown";
        }
    }
}
