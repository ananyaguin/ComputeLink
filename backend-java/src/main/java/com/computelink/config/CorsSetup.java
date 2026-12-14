package com.computelink.config;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class CorsSetup implements WebMvcConfigurer {

    /** Default LAN/dev patterns. HTTPS variants are required when the UI is served over TLS. */
    public static final String[] DEFAULT_ORIGIN_PATTERNS = {
            "http://localhost:*",
            "https://localhost:*",
            "http://127.0.0.1:*",
            "https://127.0.0.1:*",
            "http://[::1]:*",
            "https://[::1]:*",
            "http://192.168.*:*",
            "https://192.168.*:*",
            "http://10.*:*",
            "https://10.*:*",
            "http://172.*:*",
            "https://172.*:*",
            "http://*.nip.io:*",
            "https://*.nip.io:*"
    };

    public static final String[] ORIGIN_PATTERNS = resolvePatterns();

    static String[] resolvePatterns() {
        String extra = System.getenv("COMPUTELINK_CORS_ORIGINS");
        List<String> patterns = new ArrayList<>(Arrays.asList(DEFAULT_ORIGIN_PATTERNS));
        if (extra != null && !extra.isBlank()) {
            for (String part : extra.split(",")) {
                String trimmed = part.trim();
                if (!trimmed.isEmpty()) {
                    patterns.add(trimmed);
                }
            }
        }
        String publicFrontend = System.getenv("COMPUTELINK_PUBLIC_FRONTEND_URL");
        if (publicFrontend != null && !publicFrontend.isBlank()) {
            try {
                java.net.URI uri = java.net.URI.create(publicFrontend.trim());
                if (uri.getScheme() != null && uri.getHost() != null) {
                    String origin = uri.getScheme() + "://" + uri.getHost() + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
                    patterns.add(origin);
                }
            } catch (IllegalArgumentException ignored) {
                // Invalid public URL — keep defaults only.
            }
        }
        return patterns.toArray(String[]::new);
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOriginPatterns(ORIGIN_PATTERNS)
                .allowedMethods("GET", "POST", "PUT")
                .allowedHeaders(
                        "Content-Type",
                        "X-Master-Token",
                        "X-Worker-Token",
                        "X-Worker-Id",
                        "X-Join-Token",
                        "X-User-Token"
                );
    }
}
