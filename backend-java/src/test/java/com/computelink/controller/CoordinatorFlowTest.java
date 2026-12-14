package com.computelink.controller;

import com.computelink.compute.TileMath;
import com.computelink.domain.Session;
import com.computelink.domain.Task;
import com.computelink.domain.Worker;
import com.computelink.repository.SessionRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.WorkerRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class CoordinatorFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper json;

    @Autowired
    private TaskRepository tasks;

    @Autowired
    private WorkerRepository workers;

    @Autowired
    private SessionRepository sessions;

    @Test
    void rejectsAJoinWithoutConsentTokenAndAnInvalidJoinToken() throws Exception {
        String[] created = createSession("Join gate");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"display_name\":\"Ada\"}"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/sessions/" + created[0] + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"not-the-join-token\",\"display_name\":\"Ada\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("invalid or expired join link"));
        mockMvc.perform(get("/api/sessions/" + created[0] + "/join-info").header("X-Join-Token", created[2]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.consent").isNotEmpty())
                .andExpect(jsonPath("$.name").value("Join gate"));
        mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.paths['/api/sessions/{sessionId}/tasks/claim']").exists());
    }

    @Test
    void runsHeartbeatPauseLeaveAndOfflineDetection() throws Exception {
        String[] created = createSession("Workers");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/start").header("X-Master-Token", created[1]))
                .andExpect(status().isOk());
        String[] worker = join(created[0], created[2], "Ada");

        mockMvc.perform(post("/api/workers/" + worker[0] + "/heartbeat").header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ok").value(true))
                .andExpect(jsonPath("$.status").value("online"));

        mockMvc.perform(post("/api/workers/" + worker[0] + "/pause").header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("paused"));
        mockMvc.perform(post("/api/workers/" + worker[0] + "/resume").header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("online"));

        mockMvc.perform(post("/api/sessions/" + created[0] + "/tasks/claim")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", "wrong-token"))
                .andExpect(status().isUnauthorized());

        Worker stored = workers.findById(worker[0]).orElseThrow();
        stored.setLastSeenAt(LocalDateTime.now(ZoneOffset.UTC).minusMinutes(5));
        stored.setConnected(true);
        workers.save(stored);

        mockMvc.perform(post("/api/sessions/" + created[0] + "/recover").header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workers_marked_offline").value(1));
        mockMvc.perform(get("/api/sessions/" + created[0] + "/workers").header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("offline"));

        mockMvc.perform(post("/api/workers/" + worker[0] + "/leave").header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("left"));
        mockMvc.perform(post("/api/workers/" + worker[0] + "/heartbeat").header("X-Worker-Token", worker[1]))
                .andExpect(status().isConflict());
    }

    @Test
    void recoverCountsTheCallingSessionAndStillMarksOtherStaleWorkers() throws Exception {
        String[] first = createSession("Recover A");
        String[] second = createSession("Recover B");
        String[] north = join(first[0], first[2], "North");
        String[] south = join(second[0], second[2], "South");
        LocalDateTime stale = LocalDateTime.now(ZoneOffset.UTC).minusMinutes(5);
        for (String workerId : new String[] {north[0], south[0]}) {
            Worker stored = workers.findById(workerId).orElseThrow();
            stored.setLastSeenAt(stale);
            stored.setConnected(true);
            workers.save(stored);
        }

        mockMvc.perform(post("/api/sessions/" + first[0] + "/recover").header("X-Master-Token", first[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workers_marked_offline").value(1))
                .andExpect(jsonPath("$.tasks_requeued").value(0));
        mockMvc.perform(get("/api/sessions/" + first[0] + "/workers").header("X-Master-Token", first[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("offline"));
        mockMvc.perform(get("/api/sessions/" + second[0] + "/workers").header("X-Master-Token", second[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("offline"));
        mockMvc.perform(post("/api/sessions/" + second[0] + "/recover").header("X-Master-Token", second[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workers_marked_offline").value(0));
    }

    @Test
    void claimsValidatesAndRetriesAHashChainTask() throws Exception {
        String[] created = createSession("Hash");
        String[] worker = join(created[0], created[2], "Ada");
        String[] other = createSession("Other");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/tasks/claim")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1]))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/sessions/" + created[0] + "/start").header("X-Master-Token", created[1]))
                .andExpect(status().isOk());

        MvcResult job = mockMvc.perform(post("/api/sessions/" + created[0] + "/jobs")
                        .header("X-Master-Token", created[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"chain\",\"kind\":\"hash_chain\",\"total_units\":2,\"chunk_size\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task_count").value(2))
                .andExpect(jsonPath("$.status").value("queued"))
                .andReturn();
        String jobId = JsonPath.read(job.getResponse().getContentAsString(), "$.id");

        mockMvc.perform(post("/api/sessions/" + other[0] + "/tasks/claim")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1]))
                .andExpect(status().isUnauthorized());

        String claimBody = claim(created[0], worker);
        String taskId = JsonPath.read(claimBody, "$.task.task_id");
        String attemptId = JsonPath.read(claimBody, "$.task.attempt_id");
        String lease = JsonPath.read(claimBody, "$.task.lease_token");
        int start = ((Number) JsonPath.read(claimBody, "$.task.start")).intValue();
        int end = ((Number) JsonPath.read(claimBody, "$.task.end")).intValue();
        long seed = ((Number) JsonPath.read(claimBody, "$.task.seed")).longValue();

        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(attemptId, "not-the-lease-token", 1, 1)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("stale attempt ignored"));

        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(attemptId, lease, 1, 3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.status").value("FAILED"));

        mockMvc.perform(post("/api/tasks/" + taskId + "/requeue").header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REQUEUED"));

        String again = claim(created[0], worker);
        assertEquals(taskId, JsonPath.read(again, "$.task.task_id"));
        assertEquals(2, ((Number) JsonPath.read(again, "$.task.attempt_number")).intValue());
        String secondAttempt = JsonPath.read(again, "$.task.attempt_id");
        String secondLease = JsonPath.read(again, "$.task.lease_token");
        long expected = TileMath.hashChain(start, end, seed);
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(secondAttempt, secondLease, expected, 4)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.status").value("COMPLETED"));
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(secondAttempt, secondLease, expected, 4)))
                .andExpect(status().isConflict());

        Task stored = tasks.findById(taskId).orElseThrow();
        assertEquals(Task.COMPLETED, stored.getStatus());
        assertNotEquals(lease, secondLease);

        mockMvc.perform(get("/api/jobs/" + jobId).header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.completed_tasks").value(1))
                .andExpect(jsonPath("$.status").value("running"));
    }

    @Test
    void acceptsAMandelbrotTileAndRequeuesAnExpiredLease() throws Exception {
        String[] created = createSession("Tiles");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/start").header("X-Master-Token", created[1]))
                .andExpect(status().isOk());
        String[] worker = join(created[0], created[2], "Ada");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/jobs")
                        .header("X-Master-Token", created[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"set\",\"kind\":\"mandelbrot\",\"width\":48,\"height\":48,\"max_iter\":16,\"tiles\":4,\"zoom\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task_count").value(4));

        String claimBody = claim(created[0], worker);
        int tile = ((Number) JsonPath.read(claimBody, "$.task.tile")).intValue();
        int cols = ((Number) JsonPath.read(claimBody, "$.task.cols")).intValue();
        int rows = ((Number) JsonPath.read(claimBody, "$.task.rows")).intValue();
        byte[] pixels = TileMath.renderTile(tile, cols, rows, 48, 48, 16, 1);
        String taskId = JsonPath.read(claimBody, "$.task.task_id");
        String attemptId = JsonPath.read(claimBody, "$.task.attempt_id");
        String lease = JsonPath.read(claimBody, "$.task.lease_token");

        Task leased = tasks.findById(taskId).orElseThrow();
        leased.setLeaseExpiresAt(LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5));
        tasks.save(leased);
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(attemptId, lease, TileMath.fold(pixels), 2, Base64.getEncoder().encodeToString(pixels))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("lease expired; task requeued"));
        assertEquals(Task.REQUEUED, tasks.findById(taskId).orElseThrow().getStatus());

        String fresh = claim(created[0], worker);
        assertEquals(taskId, JsonPath.read(fresh, "$.task.task_id"));
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultJson(
                                JsonPath.read(fresh, "$.task.attempt_id"),
                                JsonPath.read(fresh, "$.task.lease_token"),
                                TileMath.fold(pixels),
                                6,
                                Base64.getEncoder().encodeToString(pixels)
                        )))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }

    @Test
    void marksAJobWhenTheRetryLimitIsExhausted() throws Exception {
        String[] created = createSession("Retries");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/start").header("X-Master-Token", created[1]))
                .andExpect(status().isOk());
        String[] worker = join(created[0], created[2], "Ada");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/jobs")
                        .header("X-Master-Token", created[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"one\",\"kind\":\"hash_chain\",\"total_units\":1,\"chunk_size\":1}"))
                .andExpect(status().isOk());
        String claimBody = claim(created[0], worker);
        String taskId = JsonPath.read(claimBody, "$.task.task_id");
        Task task = tasks.findById(taskId).orElseThrow();
        task.setAttemptNumber(5);
        task.setLeaseExpiresAt(LocalDateTime.now(ZoneOffset.UTC).minusSeconds(5));
        tasks.save(task);
        mockMvc.perform(post("/api/sessions/" + created[0] + "/recover").header("X-Master-Token", created[1]))
                .andExpect(status().isOk());
        assertEquals(Task.FAILED, tasks.findById(taskId).orElseThrow().getStatus());
        mockMvc.perform(get("/api/sessions/" + created[0] + "/jobs").header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("needs_attention"));
    }

    @Test
    void rejectsInvalidJobParametersAndSettings() throws Exception {
        String[] created = createSession("Limits");
        mockMvc.perform(post("/api/sessions/" + created[0] + "/jobs")
                        .header("X-Master-Token", created[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"bad\",\"kind\":\"mandelbrot\",\"width\":48}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("mandelbrot jobs need width, height, max_iter, and tiles"));
        mockMvc.perform(put("/api/sessions/" + created[0] + "/settings")
                        .header("X-Master-Token", created[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"heartbeat_interval_s\":10,\"heartbeat_timeout_s\":15,\"lease_s\":45,\"join_token_ttl_hours\":12,\"max_chunk\":1000000,\"max_tasks_per_job\":200,\"benchmark_iters\":200000,\"max_inflight\":1}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("heartbeat timeout must cover at least 3 intervals"));
    }

    @Test
    void rejectsAnExpiredJoinTokenAndStoresCapabilityHints() throws Exception {
        String[] created = createSession("Expiry");
        Session session = sessions.findById(created[0]).orElseThrow();
        session.setJoinTokenExpiresAt(LocalDateTime.now(ZoneOffset.UTC).minusMinutes(1));
        sessions.save(session);
        mockMvc.perform(post("/api/sessions/" + created[0] + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", created[2], "display_name", "Ada"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("invalid or expired join link"));

        MvcResult rotated = mockMvc.perform(post("/api/sessions/" + created[0] + "/join-token").header("X-Master-Token", created[1]))
                .andExpect(status().isOk())
                .andReturn();
        String joinUrl = JsonPath.read(rotated.getResponse().getContentAsString(), "$.join_url");
        String fresh = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        String[] worker = join(created[0], fresh, "Ada");
        mockMvc.perform(post("/api/workers/" + worker[0] + "/capabilities")
                        .header("X-Worker-Token", worker[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"hardware_concurrency\":8,\"device_memory_gb\":4,\"benchmark_ms\":12.5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hardware_concurrency").value(8))
                .andExpect(jsonPath("$.benchmark_ms").value(12.5));
    }

    private String[] createSession(String name) throws Exception {
        MvcResult created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", name))))
                .andExpect(status().isCreated())
                .andReturn();
        String body = created.getResponse().getContentAsString();
        String joinUrl = JsonPath.read(body, "$.join_url");
        String token = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        return new String[] {JsonPath.read(body, "$.session.id"), JsonPath.read(body, "$.master_token"), token};
    }

    private String[] join(String sessionId, String joinToken, String name) throws Exception {
        MvcResult joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", joinToken, "display_name", name, "device_type", "desktop"))))
                .andExpect(status().isOk())
                .andReturn();
        String body = joined.getResponse().getContentAsString();
        return new String[] {JsonPath.read(body, "$.worker_id"), JsonPath.read(body, "$.worker_token")};
    }

    private String claim(String sessionId, String[] worker) throws Exception {
        GrantSupport.startAll(mockMvc, sessionId, worker[0], worker[1]);
        return mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.task_id").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
    }

    private String resultJson(String attemptId, String lease, long value, double elapsed) throws Exception {
        return resultJson(attemptId, lease, value, elapsed, null);
    }

    private String resultJson(String attemptId, String lease, long value, double elapsed, String pixels) throws Exception {
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("attempt_id", attemptId);
        body.put("lease_token", lease);
        body.put("value", value);
        body.put("elapsed_ms", elapsed);
        if (pixels != null) {
            body.put("pixels", pixels);
        }
        return json.writeValueAsString(body);
    }
}
