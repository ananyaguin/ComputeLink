package com.computelink.controller;

import com.jayway.jsonpath.JsonPath;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class ClaimRaceTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate http;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void twoWorkersCannotClaimTheSameTaskAndSocketsRequireAuth() throws Exception {
        String sessionId = null;
        try {
            String created = post("/api/sessions", null, Map.of("name", "Race"));
            sessionId = JsonPath.read(created, "$.session.id");
            String master = JsonPath.read(created, "$.master_token");
            String joinUrl = JsonPath.read(created, "$.join_url");
            String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
            post("/api/sessions/" + sessionId + "/start", masterHeaders(master), Map.of());
            post("/api/sessions/" + sessionId + "/jobs", masterHeaders(master), Map.of(
                    "name", "one",
                    "kind", "hash_chain",
                    "total_units", 1,
                    "chunk_size", 1
            ));
            String[] first = join(sessionId, joinToken, "Ada");
            String[] second = join(sessionId, joinToken, "Bea");
            post("/api/sessions/" + sessionId + "/contribution", workerHeaders(first), Map.of());
            post("/api/sessions/" + sessionId + "/contribution", workerHeaders(second), Map.of());

            CountDownLatch ready = new CountDownLatch(2);
            CountDownLatch go = new CountDownLatch(1);
            CountDownLatch done = new CountDownLatch(2);
            List<String> taskIds = new ArrayList<>();
            List<Exception> failures = new ArrayList<>();
            String id = sessionId;
            for (String[] worker : new String[][] {first, second}) {
                Thread.startVirtualThread(() -> {
                    ready.countDown();
                    try {
                        go.await(5, TimeUnit.SECONDS);
                        HttpHeaders headers = new HttpHeaders();
                        headers.set("X-Worker-Id", worker[0]);
                        headers.set("X-Worker-Token", worker[1]);
                        String body = http.exchange(
                                "http://127.0.0.1:" + port + "/api/sessions/" + id + "/tasks/claim",
                                HttpMethod.POST,
                                new HttpEntity<>(headers),
                                String.class
                        ).getBody();
                        Object task = JsonPath.read(body, "$.task");
                        if (task instanceof Map<?, ?> claimed && claimed.get("task_id") != null) {
                            synchronized (taskIds) {
                                taskIds.add(String.valueOf(claimed.get("task_id")));
                            }
                        }
                    } catch (Exception exception) {
                        synchronized (failures) {
                            failures.add(exception);
                        }
                    } finally {
                        done.countDown();
                    }
                });
            }
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            go.countDown();
            assertTrue(done.await(10, TimeUnit.SECONDS));
            assertTrue(failures.isEmpty(), String.valueOf(failures));
            assertEquals(1, taskIds.size());

            int closed = socketStatus(sessionId, "{\"role\":\"master\",\"master_token\":\"nope\"}");
            assertEquals(4401, closed);
            int opened = socketStatus(sessionId, "{\"role\":\"master\",\"master_token\":\"" + master + "\"}");
            assertEquals(1000, opened);
        } finally {
            if (sessionId != null) {
                deleteSession(sessionId);
            }
        }
    }

    private int socketStatus(String sessionId, String auth) throws Exception {
        CompletableFuture<Integer> closed = new CompletableFuture<>();
        AtomicBoolean ready = new AtomicBoolean();
        WebSocket socket = HttpClient.newHttpClient().newWebSocketBuilder().buildAsync(
                URI.create("ws://127.0.0.1:" + port + "/ws/" + sessionId),
                new WebSocket.Listener() {
                    @Override
                    public void onOpen(WebSocket webSocket) {
                        webSocket.sendText(auth, true);
                        webSocket.request(1);
                    }

                    @Override
                    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
                        if (data.toString().contains("\"ready\"")) {
                            ready.set(true);
                            webSocket.sendClose(WebSocket.NORMAL_CLOSURE, "done");
                        }
                        webSocket.request(1);
                        return null;
                    }

                    @Override
                    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
                        closed.complete(statusCode);
                        return null;
                    }

                    @Override
                    public void onError(WebSocket webSocket, Throwable error) {
                        closed.completeExceptionally(error);
                    }
                }
        ).get(5, TimeUnit.SECONDS);
        int status = closed.get(5, TimeUnit.SECONDS);
        socket.abort();
        if (auth.contains("nope")) {
            return status;
        }
        assertTrue(ready.get());
        return status;
    }

    private String[] join(String sessionId, String token, String name) throws Exception {
        String body = post("/api/sessions/" + sessionId + "/join", null, Map.of(
                "token", token,
                "display_name", name,
                "device_type", "desktop"
        ));
        return new String[] {JsonPath.read(body, "$.worker_id"), JsonPath.read(body, "$.worker_token")};
    }

    private String post(String path, HttpHeaders headers, Map<String, ?> body) {
        HttpHeaders requestHeaders = headers == null ? new HttpHeaders() : headers;
        requestHeaders.setContentType(MediaType.APPLICATION_JSON);
        return http.exchange(
                "http://127.0.0.1:" + port + path,
                HttpMethod.POST,
                new HttpEntity<>(body, requestHeaders),
                String.class
        ).getBody();
    }

    private static HttpHeaders workerHeaders(String[] worker) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Worker-Id", worker[0]);
        headers.set("X-Worker-Token", worker[1]);
        return headers;
    }

    private static HttpHeaders masterHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Master-Token", token);
        return headers;
    }

    private void deleteSession(String sessionId) {
        jdbc.update("""
                DELETE tr FROM task_results tr
                JOIN task_attempts ta ON ta.id = tr.attempt_id
                JOIN tasks t ON t.id = ta.task_id
                JOIN jobs j ON j.id = t.job_id
                WHERE j.session_id = ?
                """, sessionId);
        jdbc.update("""
                DELETE ta FROM task_attempts ta
                JOIN tasks t ON t.id = ta.task_id
                JOIN jobs j ON j.id = t.job_id
                WHERE j.session_id = ?
                """, sessionId);
        jdbc.update("""
                DELETE t FROM tasks t
                JOIN jobs j ON j.id = t.job_id
                WHERE j.session_id = ?
                """, sessionId);
        jdbc.update("""
                DELETE wt FROM worker_telemetry wt
                JOIN workers w ON w.id = wt.worker_id
                WHERE w.session_id = ?
                """, sessionId);
        jdbc.update("""
                DELETE ra FROM review_actions ra
                JOIN submissions s ON s.id = ra.submission_id
                WHERE s.session_id = ?
                """, sessionId);
        jdbc.update("DELETE FROM submissions WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM notifications WHERE session_id = ?", sessionId);
        jdbc.update("""
                DELETE g FROM job_grants g
                JOIN jobs j ON j.id = g.job_id
                WHERE j.session_id = ?
                """, sessionId);
        jdbc.update("DELETE FROM workers WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM jobs WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM projects WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM event_logs WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM sessions WHERE id = ?", sessionId);
    }
}
