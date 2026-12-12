package com.computelink.websocket;

import java.io.IOException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

@Component
public class SessionHub {

    private final ConcurrentHashMap<String, CopyOnWriteArraySet<WebSocketSession>> sessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CopyOnWriteArraySet<WebSocketSession>> workers = new ConcurrentHashMap<>();

    public void register(String sessionId, WebSocketSession socket) {
        sessions.computeIfAbsent(sessionId, key -> new CopyOnWriteArraySet<>()).add(socket);
    }

    public void unregister(String sessionId, WebSocketSession socket) {
        Set<WebSocketSession> group = sessions.get(sessionId);
        if (group != null) {
            group.remove(socket);
        }
    }

    public void trackWorker(String workerId, WebSocketSession socket) {
        workers.computeIfAbsent(workerId, key -> new CopyOnWriteArraySet<>()).add(socket);
    }

    public void untrackWorker(String workerId, WebSocketSession socket) {
        Set<WebSocketSession> group = workers.get(workerId);
        if (group != null) {
            group.remove(socket);
        }
    }

    public boolean workerConnected(String workerId) {
        Set<WebSocketSession> group = workers.get(workerId);
        return group != null && !group.isEmpty();
    }

    public void closeWorker(String workerId) {
        Set<WebSocketSession> group = workers.remove(workerId);
        if (group == null) {
            return;
        }
        for (WebSocketSession socket : group) {
            close(socket, CloseStatus.NORMAL);
        }
    }

    public void broadcast(String sessionId, String scope) {
        Set<WebSocketSession> group = sessions.get(sessionId);
        if (group == null || group.isEmpty()) {
            return;
        }
        TextMessage message = new TextMessage("{\"type\":\"changed\",\"scope\":\"" + scope + "\"}");
        for (WebSocketSession socket : group) {
            if (!socket.isOpen()) {
                continue;
            }
            try {
                socket.sendMessage(message);
            } catch (IOException exception) {
                close(socket, CloseStatus.SERVER_ERROR);
            }
        }
    }

    public void close(WebSocketSession socket, CloseStatus status) {
        try {
            if (socket.isOpen()) {
                socket.close(status);
            }
        } catch (IOException exception) {
            // The peer is already gone.
        }
    }
}
