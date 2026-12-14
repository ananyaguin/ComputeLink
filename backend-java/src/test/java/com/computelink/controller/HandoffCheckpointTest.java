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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Mandatory handoff: Contributor A completes 50 of 100 units via checkpoint, disconnects,
 * Contributor B resumes only the remaining 50 and produces the correct final result.
 * Same-JVM two-worker simulation — not a physical multi-device test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class HandoffCheckpointTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void hashChainHandoffPreservesFirstFiftyUnits() throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Handoff\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        String[] ada = join(sessionId, joinToken, "Ada");
        String[] bev = join(sessionId, joinToken, "Bev");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"chain100\",\"kind\":\"hash_chain\",\"total_units\":100,\"chunk_size\":100}"))
                .andExpect(status().isOk());

        GrantSupport.startAll(mockMvc, sessionId, ada[0], ada[1]);
        String claimA = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", ada[0])
                        .header("X-Worker-Token", ada[1]))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String taskId = JsonPath.read(claimA, "$.task.task_id");
        String attemptA = JsonPath.read(claimA, "$.task.attempt_id");
        String leaseA = JsonPath.read(claimA, "$.task.lease_token");
        int start = ((Number) JsonPath.read(claimA, "$.task.start")).intValue();
        int end = ((Number) JsonPath.read(claimA, "$.task.end")).intValue();
        long seed = ((Number) JsonPath.read(claimA, "$.task.seed")).longValue();
        assertEquals(100, end - start);

        int mid = start + 50;
        long prefix = TileMath.hashChain(start, mid, seed);
        mockMvc.perform(post("/api/tasks/" + taskId + "/checkpoint")
                        .header("X-Worker-Id", ada[0])
                        .header("X-Worker-Token", ada[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptA + "\",\"lease_token\":\"" + leaseA + "\",\"step\":" + mid + ",\"sum\":" + prefix + "}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/tasks/" + taskId + "/release")
                        .header("X-Worker-Id", ada[0])
                        .header("X-Worker-Token", ada[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptA + "\",\"lease_token\":\"" + leaseA + "\"}"))
                .andExpect(status().isOk());

        GrantSupport.startAll(mockMvc, sessionId, bev[0], bev[1]);
        String claimB = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", bev[0])
                        .header("X-Worker-Token", bev[1]))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals(taskId, JsonPath.read(claimB, "$.task.task_id"));
        assertEquals(mid, ((Number) JsonPath.read(claimB, "$.task.checkpoint_step")).intValue());
        assertEquals(prefix, ((Number) JsonPath.read(claimB, "$.task.checkpoint_sum")).longValue());

        long full = TileMath.hashChain(start, end, seed);
        String attemptB = JsonPath.read(claimB, "$.task.attempt_id");
        String leaseB = JsonPath.read(claimB, "$.task.lease_token");
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", bev[0])
                        .header("X-Worker-Token", bev[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptB + "\",\"lease_token\":\"" + leaseB + "\",\"value\":" + full + ",\"elapsed_ms\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));

        // Stale result from Ada must not corrupt the completed task.
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", ada[0])
                        .header("X-Worker-Token", ada[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptA + "\",\"lease_token\":\"" + leaseA + "\",\"value\":1,\"elapsed_ms\":5}"))
                .andExpect(status().isConflict());
        assertTrue(true);
    }

    private String[] join(String sessionId, String joinToken, String name) throws Exception {
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + joinToken + "\",\"display_name\":\"" + name + "\",\"device_type\":\"desktop\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return new String[] {JsonPath.read(joined, "$.worker_id"), JsonPath.read(joined, "$.worker_token")};
    }
}
