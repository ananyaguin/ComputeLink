package com.computelink.exception;

import com.computelink.dto.ApiError;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    void illegalArgumentBecomesBadRequest() {
        var response = handler.handleIllegalArgument(new IllegalArgumentException("missing field"));

        ApiError body = response.getBody();
        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        assertEquals(400, body.status());
        assertEquals("missing field", body.message());
    }

    @Test
    void unexpectedExceptionHidesTheCause() {
        var response = handler.handleUnexpected(new IllegalStateException("password=secret"));

        ApiError body = response.getBody();
        assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, response.getStatusCode());
        assertEquals("Unexpected error", body.message());
    }

    @Test
    void responseStatusUsesTheReason() {
        var response = handler.handleStatus(new ResponseStatusException(HttpStatus.NOT_FOUND, "session not found"));

        assertEquals(HttpStatus.NOT_FOUND, response.getStatusCode());
        assertEquals("session not found", response.getBody().message());
    }
}
