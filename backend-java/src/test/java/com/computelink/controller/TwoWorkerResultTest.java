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

import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class TwoWorkerResultTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void twoWorkersReceiveDifferentTasksAndBothResultsAreStored() throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Two workers\"}"))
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
        assertNotEquals(ada[0], bev[0]);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"split\",\"kind\":\"sum_squares\",\"total_units\":8,\"chunk_size\":4}"))
                .andExpect(status().isOk());
        String[] first = claim(sessionId, ada);
        String[] second = claim(sessionId, bev);
        assertNotEquals(first[0], second[0]);
        submit(first);
        submit(second);
    }

    private String[] join(String sessionId, String joinToken, String name) throws Exception {
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + joinToken + "\",\"display_name\":\"" + name + "\",\"device_type\":\"desktop\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return new String[] {JsonPath.read(joined, "$.worker_id"), JsonPath.read(joined, "$.worker_token")};
    }

    private String[] claim(String sessionId, String[] worker) throws Exception {
        GrantSupport.startAll(mockMvc, sessionId, worker[0], worker[1]);
        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", worker[0])
                        .header("X-Worker-Token", worker[1]))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        int start = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        int end = ((Number) JsonPath.read(claim, "$.task.end")).intValue();
        return new String[] {
                JsonPath.read(claim, "$.task.task_id"),
                JsonPath.read(claim, "$.task.attempt_id"),
                JsonPath.read(claim, "$.task.lease_token"),
                Integer.toString(start),
                Integer.toString(end),
                worker[0],
                worker[1]
        };
    }

    private void submit(String[] claimed) throws Exception {
        long value = TileMath.mask32(TileMath.sumSquares(Integer.parseInt(claimed[3]), Integer.parseInt(claimed[4])));
        mockMvc.perform(post("/api/tasks/" + claimed[0] + "/result")
                        .header("X-Worker-Id", claimed[5])
                        .header("X-Worker-Token", claimed[6])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + claimed[1] + "\",\"lease_token\":\"" + claimed[2] + "\",\"value\":" + value + ",\"elapsed_ms\":3}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }
}
