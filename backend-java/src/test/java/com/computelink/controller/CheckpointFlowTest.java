package com.computelink.controller;

import com.computelink.compute.TileMath;
import com.jayway.jsonpath.JsonPath;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class CheckpointFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void hashChainCheckpointRestoresOnTheNextClaim() throws Exception {
        String[] session = open("Hash");
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"chain\",\"kind\":\"hash_chain\",\"total_units\":4,\"chunk_size\":4}"))
                .andExpect(status().isOk());
        String claim = claim(session);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        int start = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        long seed = ((Number) JsonPath.read(claim, "$.task.seed")).longValue();
        long prefix = TileMath.hashChain(start, start + 2, seed);
        postCheckpoint(session, taskId, attemptId, lease, start + 2, 1).andExpect(status().isConflict());
        postCheckpoint(session, taskId, attemptId, lease, start + 2, prefix).andExpect(status().isOk());
        mockMvc.perform(post("/api/tasks/" + taskId + "/release")
                        .header("X-Worker-Id", session[2])
                        .header("X-Worker-Token", session[3])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\"}"))
                .andExpect(status().isOk());
        String again = claim(session);
        org.junit.jupiter.api.Assertions.assertEquals(start + 2, ((Number) JsonPath.read(again, "$.task.checkpoint_step")).intValue());
        org.junit.jupiter.api.Assertions.assertEquals(prefix, ((Number) JsonPath.read(again, "$.task.checkpoint_sum")).longValue());
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", session[2])
                        .header("X-Worker-Token", session[3])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultBody(again, TileMath.hashChain(start, start + 4, seed))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }

    @Test
    void staleCheckpointCannotOverwriteNewerProgress() throws Exception {
        String[] session = open("Stale");
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"chain\",\"kind\":\"hash_chain\",\"total_units\":8,\"chunk_size\":8}"))
                .andExpect(status().isOk());
        String claim = claim(session);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        int start = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        long seed = ((Number) JsonPath.read(claim, "$.task.seed")).longValue();
        long mid = TileMath.hashChain(start, start + 4, seed);
        long early = TileMath.hashChain(start, start + 2, seed);
        postCheckpoint(session, taskId, attemptId, lease, start + 4, mid).andExpect(status().isOk());
        postCheckpoint(session, taskId, attemptId, lease, start + 2, early)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("stale checkpoint cannot overwrite newer progress"));
        postCheckpoint(session, taskId, attemptId, lease, start + 4, mid).andExpect(status().isOk());
    }

    @Test
    void monteCarloCheckpointRestoresOnTheNextClaim() throws Exception {
        String[] session = open("Pi");
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"pi\",\"kind\":\"monte_carlo_pi\",\"total_units\":1000,\"chunk_size\":1000}"))
                .andExpect(status().isOk());
        String claim = claim(session);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        int start = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        long seed = ((Number) JsonPath.read(claim, "$.task.seed")).longValue();
        long hits = TileMath.monteCarloHits(start, start + 200, seed);
        postCheckpoint(session, taskId, attemptId, lease, start + 200, hits).andExpect(status().isOk());
        mockMvc.perform(post("/api/tasks/" + taskId + "/release")
                        .header("X-Worker-Id", session[2])
                        .header("X-Worker-Token", session[3])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\"}"))
                .andExpect(status().isOk());
        String again = claim(session);
        org.junit.jupiter.api.Assertions.assertEquals(start + 200, ((Number) JsonPath.read(again, "$.task.checkpoint_step")).intValue());
        org.junit.jupiter.api.Assertions.assertEquals(hits, ((Number) JsonPath.read(again, "$.task.checkpoint_sum")).longValue());
    }

    @Test
    void mandelbrotRowCheckpointIsCheckedAndTheTileRestarts() throws Exception {
        String[] session = open("Tiles");
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"set\",\"kind\":\"mandelbrot\",\"width\":48,\"height\":48,\"max_iter\":16,\"tiles\":4,\"zoom\":1}"))
                .andExpect(status().isOk());
        String claim = claim(session);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        int tile = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        int cols = ((Number) JsonPath.read(claim, "$.task.cols")).intValue();
        int rows = ((Number) JsonPath.read(claim, "$.task.rows")).intValue();
        int width = ((Number) JsonPath.read(claim, "$.task.width")).intValue();
        int height = ((Number) JsonPath.read(claim, "$.task.height")).intValue();
        int maxIter = ((Number) JsonPath.read(claim, "$.task.max_iter")).intValue();
        int zoom = ((Number) JsonPath.read(claim, "$.task.zoom")).intValue();
        long row = TileMath.foldTileRows(tile, cols, rows, width, height, maxIter, zoom, 1);
        postCheckpoint(session, taskId, attemptId, lease, 1, 1).andExpect(status().isConflict());
        postCheckpoint(session, taskId, attemptId, lease, 1, row).andExpect(status().isOk());
        mockMvc.perform(post("/api/tasks/" + taskId + "/release")
                        .header("X-Worker-Id", session[2])
                        .header("X-Worker-Token", session[3])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\"}"))
                .andExpect(status().isOk());
        String again = claim(session);
        org.junit.jupiter.api.Assertions.assertFalse(again.contains("checkpoint_step"));
    }

    private String[] open(String name) throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + joinToken + "\",\"display_name\":\"Ada\",\"device_type\":\"desktop\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");
        return new String[] {sessionId, master, workerId, workerToken};
    }

    private String claim(String[] session) throws Exception {
        GrantSupport.startAll(mockMvc, session[0], session[2], session[3]);
        return mockMvc.perform(post("/api/sessions/" + session[0] + "/tasks/claim")
                        .header("X-Worker-Id", session[2])
                        .header("X-Worker-Token", session[3]))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private org.springframework.test.web.servlet.ResultActions postCheckpoint(
            String[] session,
            String taskId,
            String attemptId,
            String lease,
            long step,
            long sum
    ) throws Exception {
        return mockMvc.perform(post("/api/tasks/" + taskId + "/checkpoint")
                .header("X-Worker-Id", session[2])
                .header("X-Worker-Token", session[3])
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"step\":" + step + ",\"sum\":" + sum + "}"));
    }

    private static String resultBody(String claim, long value) {
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        return "{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"value\":" + value + ",\"elapsed_ms\":4}";
    }
}
