package com.computelink.service;

import com.computelink.domain.Worker;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ScheduleDecisionTest {

    @Test
    void normalizeAcceptsRoundRobinAndAi() {
        assertEquals("eager", Schedule.normalize("eager"));
        assertEquals("rule", Schedule.normalize("rule"));
        assertEquals("ai", Schedule.normalize("ai"));
        assertEquals("round_robin", Schedule.normalize("round_robin"));
        assertEquals("eager", Schedule.normalize("mystery"));
    }

    @Test
    void ruleUsesTheStoredBenchmarkAndStaysUnderAMillisecond() {
        assertEquals("oldest", Schedule.ruleOrder(null));
        assertEquals("smallest", Schedule.ruleOrder(500.0));
        assertEquals("largest", Schedule.ruleOrder(40.0));
        long started = System.nanoTime();
        for (int i = 0; i < 1_000; i++) {
            Schedule.ruleOrder(i % 2 == 0 ? 40.0 : 500.0);
        }
        long each = (System.nanoTime() - started) / 1_000;
        System.out.println("schedule-decision-ns=" + each);
        assertTrue(each < 1_000_000, "schedule-decision-ns=" + each);
    }

    @Test
    void unusablePredictionFallsBackAndAHigherEstimateWaits() {
        AiAdvisor advisor = new AiAdvisor(new ObjectMapper(), "http://127.0.0.1:9", "", "ai");
        Worker worker = new Worker();
        worker.setId("worker-1");
        AiAdvisor.Advice down = advisor.advise(worker, java.util.List.of(), "task-1", "hash_chain", 10, 200_000, false, 0, java.util.List.of());
        assertFalse(down.usable());
        assertTrue(down.reason().contains("unavailable"));

        String body = """
                {"recommended_worker_id":"worker-2","workers":[
                  {"worker_id":"worker-1","suitability":0.4,"failure_risk":0.1,"predicted_ms":80,"expected_ms":90},
                  {"worker_id":"worker-2","suitability":0.9,"failure_risk":0.1,"predicted_ms":20,"expected_ms":22}
                ]}
                """;
        AiAdvisor.Advice wait = advisor.parse(body, "worker-1", true);
        assertTrue(wait.usable());
        assertTrue(wait.withhold());
        AiAdvisor.Advice alone = advisor.parse(body, "worker-1", false);
        assertTrue(alone.usable());
        assertFalse(alone.withhold());
    }
}
