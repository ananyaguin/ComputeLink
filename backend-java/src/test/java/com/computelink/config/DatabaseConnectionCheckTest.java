package com.computelink.config;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DatabaseConnectionCheckTest {

    @Test
    void blankUsernameStopsStartup() {
        DatabaseConnectionCheck check = new DatabaseConnectionCheck(
                mock(DataSource.class),
                " ",
                "jdbc:mysql://localhost:3306/computelink_db"
        );

        IllegalStateException error = assertThrows(
                IllegalStateException.class,
                () -> check.run(new DefaultApplicationArguments())
        );

        assertTrue(error.getMessage().contains("DB_USERNAME"));
    }

    @Test
    void failedConnectionStopsStartup() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        when(dataSource.getConnection()).thenThrow(new SQLException("Communications link failure"));
        DatabaseConnectionCheck check = new DatabaseConnectionCheck(
                dataSource,
                "computelink",
                "jdbc:mysql://localhost:3306/computelink_db"
        );

        IllegalStateException error = assertThrows(
                IllegalStateException.class,
                () -> check.run(new DefaultApplicationArguments())
        );

        assertTrue(error.getMessage().contains("Could not connect to MySQL"));
        assertTrue(error.getMessage().contains("will not start on SQLite or H2"));
    }

    @Test
    void successfulPingAllowsStartup() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        Statement statement = mock(Statement.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.createStatement()).thenReturn(statement);
        DatabaseConnectionCheck check = new DatabaseConnectionCheck(
                dataSource,
                "computelink",
                "jdbc:mysql://localhost:3306/computelink_db"
        );

        check.run(new DefaultApplicationArguments());

        verify(statement).execute("SELECT 1");
    }
}
