package com.computelink.service;

import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class AiAdvisor {

    private static final Logger log = LoggerFactory.getLogger(AiAdvisor.class);

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(300)).build();
    private final ObjectMapper json;
    private final String aiUrl;
    private final String aiToken;
    private final String scheduler;

    public AiAdvisor(
            ObjectMapper json,
            @Value("${computelink.ai-url:http://127.0.0.1:8001}") String aiUrl,
            @Value("${computelink.ai-token:}") String aiToken,
            @Value("${computelink.scheduler:eager}") String scheduler
    ) {
        this.json = json;
        this.aiUrl = aiUrl;
        this.aiToken = aiToken;
        this.scheduler = Schedule.normalize(scheduler);
    }

    private HttpRequest.Builder post(String path, String body, Duration timeout) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(aiUrl + path))
                .timeout(timeout)
                .header("Content-Type", "application/json");
        if (aiToken != null && !aiToken.isBlank()) {
            builder.header("X-Ai-Token", aiToken);
        }
        return builder.POST(HttpRequest.BodyPublishers.ofString(body));
    }

    public String mode() {
        return scheduler;
    }

    public String trainMeasured(List<Map<String, Object>> rows) {
        try {
            Map<String, Object> body = Map.of("rows", rows, "source", "measured");
            HttpRequest request = post("/v1/train", json.writeValueAsString(body), Duration.ofSeconds(5)).build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "prediction service rejected training");
            }
            return response.body();
        } catch (ResponseStatusException exception) {
            throw exception;
        } catch (Exception exception) {
            log.info("prediction service unavailable");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "prediction service unavailable");
        }
    }

    public Wire.AssessmentView assessDevice(Worker worker, String kind, int units) {
        try {
            Map<String, Object> body = workerRow(worker, available(worker), 0);
            HttpRequest request = post("/v1/workers/suitability", json.writeValueAsString(body), Duration.ofMillis(300)).build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                return null;
            }
            JsonNode root = json.readTree(response.body());
            Double suitability = number(root.get("suitability"));
            String reason = text(root.get("reason"));
            boolean suitable = suitability != null && suitability >= 0.45;
            return new Wire.AssessmentView(
                    suitable,
                    reason == null ? (suitable ? "Prediction service marked this device as suitable." : "Prediction service marked this device as a weak fit.") : reason,
                    "Suitability score from the prediction service: " + (suitability == null ? "n/a" : suitability),
                    units <= 0 ? "Use the published task size." : "About " + units + " units per task.",
                    "Duration prediction is available when measured history has been trained.",
                    suitable ? "" : "Consider a lighter job or a different device.",
                    "python"
            );
        } catch (Exception exception) {
            log.info("prediction service unavailable");
            return null;
        }
    }

    public Advice advise(
            Worker claimant,
            List<Worker> others,
            String taskId,
            String kind,
            int units,
            int benchmarkIters,
            boolean otherAvailable,
            int inflight,
            List<Map<String, Object>> history
    ) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            List<Map<String, Object>> workers = new ArrayList<>();
            workers.add(workerRow(claimant, true, inflight));
            for (Worker other : others) {
                if (!other.getId().equals(claimant.getId())) {
                    workers.add(workerRow(other, available(other), 0));
                }
            }
            body.put("workers", workers);
            body.put("tasks", List.of(Map.of(
                    "id", taskId,
                    "kind", kind,
                    "status", "PENDING",
                    "units", units
            )));
            body.put("history", history == null ? List.of() : history);
            body.put("benchmark_iters", benchmarkIters);
            HttpRequest request = post("/v1/allocate/recommend", json.writeValueAsString(body), Duration.ofMillis(300)).build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.info("prediction service status {}", response.statusCode());
                return Advice.fallback("Prediction service returned HTTP " + response.statusCode() + ".");
            }
            return parse(response.body(), claimant.getId(), otherAvailable);
        } catch (Exception exception) {
            log.info("prediction service unavailable");
            return Advice.fallback("Prediction service unavailable.");
        }
    }

    public Advice parse(String body, String workerId, boolean otherAvailable) {
        try {
            JsonNode root = json.readTree(body);
            JsonNode rows = root.get("workers");
            if (rows == null || !rows.isArray()) {
                return Advice.fallback("Prediction response did not include workers.");
            }
            String recommended = text(root.get("recommended_worker_id"));
            JsonNode self = null;
            JsonNode chosen = null;
            for (JsonNode row : rows) {
                String id = text(row.get("worker_id"));
                if (workerId.equals(id)) {
                    self = row;
                }
                if (recommended != null && recommended.equals(id)) {
                    chosen = row;
                }
            }
            if (self == null) {
                return Advice.fallback("Prediction response omitted the claiming worker.");
            }
            Double predicted = number(self.get("predicted_ms"));
            Double risk = number(self.get("failure_risk"));
            Double suitability = number(self.get("suitability"));
            if (predicted == null || predicted < 0 || predicted > 3_600_000
                    || risk == null || risk < 0 || risk > 1
                    || suitability == null || suitability < 0 || suitability > 1) {
                return Advice.fallback("Prediction values were missing or outside the accepted range.");
            }
            Double mine = number(self.get("expected_ms"));
            Double theirs = chosen == null ? null : number(chosen.get("expected_ms"));
            if (recommended != null && !recommended.equals(workerId) && otherAvailable && mine != null && theirs != null && mine > theirs) {
                return new Advice(
                        true,
                        true,
                        "AI recommended another available worker at " + theirs + " ms versus " + mine + " ms, so this claim waits.",
                        predicted
                );
            }
            String waiting = recommended != null && !recommended.equals(workerId)
                    ? " No other available worker is in the session, so this worker takes the oldest task."
                    : "";
            return new Advice(true, false, "AI predicted " + predicted + " ms for this worker." + waiting, predicted);
        } catch (Exception exception) {
            return Advice.fallback("Prediction response was not usable.");
        }
    }

    private static Map<String, Object> workerRow(Worker worker, boolean available, int inflight) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", worker.getId());
        row.put("available", available);
        row.put("benchmark_ms", worker.getBenchmarkMs());
        row.put("inflight", inflight);
        row.put("missed_heartbeats", worker.getMissedHeartbeats());
        row.put("recent_failures", 0);
        row.put("disconnect_count", 0);
        return row;
    }

    static boolean available(Worker worker) {
        return worker.getLeftAt() == null && worker.isConnected() && !worker.isPaused();
    }

    private static String text(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        String value = node.asText();
        return value.isBlank() ? null : value;
    }

    private static Double number(JsonNode node) {
        if (node == null || node.isNull() || !node.isNumber()) {
            return null;
        }
        return node.doubleValue();
    }

    public record Advice(boolean usable, boolean withhold, String reason, Double predictedMs) {
        static Advice fallback(String reason) {
            return new Advice(false, false, reason, null);
        }

        public Advice(boolean usable, boolean withhold, String reason) {
            this(usable, withhold, reason, null);
        }
    }
}
