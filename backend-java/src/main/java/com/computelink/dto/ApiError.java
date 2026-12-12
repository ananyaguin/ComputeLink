package com.computelink.dto;

public record ApiError(int status, String error, String message, String detail) {

    public ApiError(int status, String error, String message) {
        this(status, error, message, message);
    }
}
