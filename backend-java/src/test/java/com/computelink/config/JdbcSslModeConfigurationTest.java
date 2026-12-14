package com.computelink.config;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.util.PropertyPlaceholderHelper;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JdbcSslModeConfigurationTest {

    @Test
    void applicationYmlUsesSslModeWithoutLegacySslFlags() throws Exception {
        String yaml;
        try (InputStream in = new ClassPathResource("application.yml").getInputStream()) {
            yaml = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }

        assertTrue(yaml.contains("sslMode=${DB_SSL_MODE:VERIFY_IDENTITY}"));
        assertFalse(yaml.contains("useSSL="));
        assertFalse(yaml.contains("requireSSL="));
        assertFalse(yaml.contains("verifyServerCertificate="));
        assertFalse(yaml.contains("trustCertificateKeyStoreUrl="));
    }

    @Test
    void defaultSslModeIsVerifyIdentity() {
        String template =
                "jdbc:mysql://host:4000/db?allowPublicKeyRetrieval=true&sslMode=${DB_SSL_MODE:VERIFY_IDENTITY}&serverTimezone=UTC";
        PropertyPlaceholderHelper helper = new PropertyPlaceholderHelper("${", "}", ":", true);
        // Ignore process env so the YAML default (VERIFY_IDENTITY) is exercised.
        String resolved = helper.replacePlaceholders(template, name -> null);

        assertTrue(resolved.contains("sslMode=VERIFY_IDENTITY"));
        assertFalse(resolved.contains("useSSL="));
        assertFalse(resolved.contains("requireSSL="));
    }

    @Test
    void dbSslModeOverrideIsHonored() {
        String template =
                "jdbc:mysql://host:3306/db?allowPublicKeyRetrieval=true&sslMode=${DB_SSL_MODE:VERIFY_IDENTITY}&serverTimezone=UTC";
        PropertyPlaceholderHelper helper = new PropertyPlaceholderHelper("${", "}", ":", true);
        String resolved = helper.replacePlaceholders(
                template,
                name -> "DB_SSL_MODE".equals(name) ? "DISABLED" : null
        );

        assertTrue(resolved.contains("sslMode=DISABLED"));
    }
}
