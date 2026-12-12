package com.computelink.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class CorsSetup implements WebMvcConfigurer {

    public static final String[] ORIGIN_PATTERNS = {
            "http://localhost:*",
            "http://127.0.0.1:*",
            "http://[::1]:*",
            "http://192.168.*:*",
            "http://10.*:*",
            "http://172.*:*",
            "http://*.nip.io:*"
    };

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
