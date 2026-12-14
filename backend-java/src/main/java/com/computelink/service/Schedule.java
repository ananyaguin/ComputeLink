package com.computelink.service;

/** Deterministic task choice for one claiming worker. Eager stays the oldest task. */
public final class Schedule {

    private Schedule() {
    }

    public static String normalize(String mode) {
        if ("rule".equals(mode) || "ai".equals(mode) || "round_robin".equals(mode)) {
            return mode;
        }
        return "eager";
    }

    public static String ruleOrder(Double benchmarkMs) {
        if (benchmarkMs == null) {
            return "oldest";
        }
        return benchmarkMs > 200 ? "smallest" : "largest";
    }

    public static String ruleReason(Double benchmarkMs) {
        if (benchmarkMs == null) {
            return "No benchmark is stored, so the oldest pending task is assigned.";
        }
        long rounded = Math.round(benchmarkMs);
        if (benchmarkMs > 200) {
            return "Benchmark " + rounded + " ms is above 200 ms, so the smallest range is assigned.";
        }
        return "Benchmark " + rounded + " ms is within 200 ms, so the largest range is assigned.";
    }
}
