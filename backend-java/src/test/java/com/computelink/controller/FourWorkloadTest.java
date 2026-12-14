package com.computelink.controller;

import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.computelink.compute.RenderMath;
import com.computelink.compute.TileMath;
import com.jayway.jsonpath.JsonPath;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class FourWorkloadTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void createsAllFourExecutableCategories() throws Exception {
        String owner = register("owner-four@example.com", "Owner");
        String body = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Four workloads\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(body, "$.session.id");
        String master = JsonPath.read(body, "$.master_token");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Math\",\"kind\":\"monte_carlo_pi\",\"total_units\":1000,\"chunk_size\":500}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("monte_carlo_pi"))
                .andExpect(jsonPath("$.task_count").value(2));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Render\",\"kind\":\"render_3d\",\"width\":80,\"height\":60,\"tiles\":4,\"samples\":1,\"scene\":\"default\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("render_3d"))
                .andExpect(jsonPath("$.task_count").value(greaterThanOrEqualTo(1)));

        BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 48; y++) {
            for (int x = 0; x < 64; x++) {
                image.setRGB(x, y, (x << 16) | (y << 8) | 40);
            }
        }
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        ImageIO.write(image, "png", png);
        MockMultipartFile file = new MockMultipartFile("file", "sample.png", "image/png", png.toByteArray());
        String assetBody = mockMvc.perform(multipart("/api/sessions/" + sessionId + "/assets")
                        .file(file)
                        .param("kind", "image")
                        .header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("input_image"))
                .andReturn().getResponse().getContentAsString();
        String assetId = JsonPath.read(assetBody, "$.id");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Image\",\"kind\":\"image_processing\",\"asset_id\":\"" + assetId + "\",\"operation\":\"grayscale\",\"tiles\":4}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("image_processing"))
                .andExpect(jsonPath("$.task_count").value(greaterThanOrEqualTo(1)));

        MockMultipartFile video = new MockMultipartFile(
                "file",
                "clip.mp4",
                "video/mp4",
                new byte[] {0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d}
        );
        String videoBody = mockMvc.perform(multipart("/api/sessions/" + sessionId + "/assets")
                        .file(video)
                        .param("kind", "video")
                        .header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("input_video"))
                .andReturn().getResponse().getContentAsString();
        String videoId = JsonPath.read(videoBody, "$.id");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Video\",\"kind\":\"video_processing\",\"asset_id\":\"" + videoId + "\",\"operation\":\"grayscale\",\"frame_count\":8,\"frames_per_task\":4,\"fps\":2,\"width\":160,\"height\":90}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("video_processing"))
                .andExpect(jsonPath("$.task_count").value(2));

        mockMvc.perform(get("/api/workloads"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == 'render_3d')].executable").value(hasItem(true)))
                .andExpect(jsonPath("$[?(@.id == 'image_processing')].executable").value(hasItem(true)))
                .andExpect(jsonPath("$[?(@.id == 'video_processing')].executable").value(hasItem(true)));
    }

    @Test
    void render3dResultValidatesAgainstJavaSpotCheck() throws Exception {
        String owner = register("owner-render@example.com", "Owner");
        String contributor = register("worker-render@example.com", "Worker");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Render verify\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);

        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());

        String jobBody = mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Tiny render\",\"kind\":\"render_3d\",\"width\":48,\"height\":48,\"tiles\":1,\"samples\":1,\"scene\":\"default\",\"publish\":true}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String jobId = JsonPath.read(jobBody, "$.id");

        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + joinToken + "\",\"display_name\":\"W\",\"consent\":true}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/accept")
                        .header("X-User-Token", contributor))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/start")
                        .header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contributing").value(true));

        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.kind").value("render_3d"))
                .andReturn().getResponse().getContentAsString();
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");

        byte[] pixels = RenderMath.renderTile(0, 1, 1, 48, 48, 1, "default");
        long value = TileMath.fold(pixels);
        String encoded = Base64.getEncoder().encodeToString(pixels);

        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"value\":" + value + ",\"elapsed_ms\":12,\"pixels\":\"" + encoded + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));

        mockMvc.perform(get("/api/jobs/" + jobId).header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("completed"))
                .andExpect(jsonPath("$.assembled.kind").value("render_3d"));
    }

    private String register(String email, String name) throws Exception {
        String body = mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"password1\",\"display_name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.token");
    }
}
