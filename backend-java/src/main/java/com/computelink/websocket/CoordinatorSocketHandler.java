package com.computelink.websocket;

import com.computelink.domain.SessionMember;
import com.computelink.domain.User;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.service.AccountService;
import com.computelink.service.CoordinatorKit;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.server.ResponseStatusException;

@Component
public class CoordinatorSocketHandler extends TextWebSocketHandler {

    static final CloseStatus UNAUTHORIZED = new CloseStatus(4401, "unauthorized");

    private final CoordinatorKit kit;
    private final AccountService accounts;
    private final SessionMemberRepository members;
    private final SessionHub hub;
    private final ObjectMapper json;

    public CoordinatorSocketHandler(
            CoordinatorKit kit,
            AccountService accounts,
            SessionMemberRepository members,
            SessionHub hub,
            ObjectMapper json
    ) {
        this.kit = kit;
        this.accounts = accounts;
        this.members = members;
        this.hub = hub;
        this.json = json;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        session.getAttributes().put("authed", Boolean.FALSE);
        Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                return;
            }
            if (session.isOpen() && !Boolean.TRUE.equals(session.getAttributes().get("authed"))) {
                hub.close(session, UNAUTHORIZED);
            }
        });
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        JsonNode body;
        try {
            body = json.readTree(message.getPayload());
        } catch (Exception exception) {
            hub.close(session, UNAUTHORIZED);
            return;
        }
        if (!Boolean.TRUE.equals(session.getAttributes().get("authed"))) {
            authenticate(session, body);
            return;
        }
        if (body.has("type") && "ping".equals(body.get("type").asText())) {
            session.sendMessage(new TextMessage("{\"type\":\"pong\"}"));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String sessionId = (String) session.getAttributes().get("sessionId");
        String workerId = (String) session.getAttributes().get("workerId");
        if (sessionId != null) {
            hub.unregister(sessionId, session);
        }
        if (workerId != null) {
            hub.untrackWorker(workerId, session);
            if (sessionId != null) {
                hub.broadcast(sessionId, "workers");
            }
        }
    }

    private void authenticate(WebSocketSession session, JsonNode body) throws Exception {
        String sessionId = sessionId(session);
        if (!body.isObject() || !body.hasNonNull("role")) {
            hub.close(session, UNAUTHORIZED);
            return;
        }
        String role = body.get("role").asText();
        try {
            if ("master".equals(role)) {
                kit.requireMaster(sessionId, text(body, "master_token"));
            } else if ("worker".equals(role)) {
                var worker = kit.requireWorker(text(body, "worker_id"), text(body, "worker_token"));
                if (!worker.getSession().getId().equals(sessionId)) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
                }
                session.getAttributes().put("workerId", worker.getId());
                hub.trackWorker(worker.getId(), session);
            } else if ("user".equals(role)) {
                User user = accounts.requireUser(text(body, "user_token"));
                SessionMember member = members.findBySession_IdAndUser_Id(sessionId, user.getId()).orElse(null);
                if (member == null || member.getRemovedAt() != null) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "not a session member");
                }
            } else {
                hub.close(session, UNAUTHORIZED);
                return;
            }
        } catch (ResponseStatusException exception) {
            hub.close(session, UNAUTHORIZED);
            return;
        }
        session.getAttributes().put("authed", Boolean.TRUE);
        session.getAttributes().put("sessionId", sessionId);
        hub.register(sessionId, session);
        if (session.getAttributes().get("workerId") != null) {
            hub.broadcast(sessionId, "workers");
        }
        session.sendMessage(new TextMessage(json.writeValueAsString(Map.of("type", "ready"))));
    }

    private static String sessionId(WebSocketSession session) {
        String path = session.getUri() == null ? "" : session.getUri().getPath();
        int slash = path.lastIndexOf('/');
        return slash < 0 ? "" : path.substring(slash + 1);
    }

    private static String text(JsonNode body, String field) {
        return body.hasNonNull(field) ? body.get(field).asText() : "";
    }
}
