package com.computelink.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class PayloadLimitFilter extends OncePerRequestFilter {

    static final int MAX_BODY = 65_536;
    static final int RESULT_BODY = 400_000;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String method = request.getMethod();
        if ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method)) {
            int limit = request.getRequestURI().endsWith("/result") ? RESULT_BODY : MAX_BODY;
            long length = request.getContentLengthLong();
            if (length > limit) {
                response.setStatus(413);
                response.setContentType("application/json");
                response.getWriter().write(
                        "{\"status\":413,\"error\":\"Payload Too Large\",\"message\":\"payload too large\",\"detail\":\"payload too large\"}"
                );
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
