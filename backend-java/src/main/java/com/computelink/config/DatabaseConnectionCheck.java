package com.computelink.config;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Component
public class DatabaseConnectionCheck implements ApplicationRunner {

    private final DataSource dataSource;
    private final String username;
    private final String url;

    public DatabaseConnectionCheck(
            DataSource dataSource,
            @Value("${spring.datasource.username:}") String username,
            @Value("${spring.datasource.url}") String url
    ) {
        this.dataSource = dataSource;
        this.username = username;
        this.url = url;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (username == null || username.isBlank()) {
            throw new IllegalStateException(
                    "DB_USERNAME is not set. Set DB_HOST, DB_PORT, DB_NAME, DB_USERNAME, and DB_PASSWORD. "
                            + "This process uses MySQL only and will not start on SQLite or H2."
            );
        }
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("SELECT 1");
        } catch (SQLException exception) {
            throw new IllegalStateException(
                    "Could not connect to MySQL at " + url
                            + ". Check DB_HOST, DB_PORT, DB_NAME, DB_USERNAME, and DB_PASSWORD. "
                            + "This process uses MySQL only and will not start on SQLite or H2.",
                    exception
            );
        }
    }
}
