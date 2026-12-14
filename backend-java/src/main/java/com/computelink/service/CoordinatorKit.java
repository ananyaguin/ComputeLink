package com.computelink.service;

import com.computelink.domain.EventLog;
import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Worker;
import com.computelink.repository.EventLogRepository;
import com.computelink.repository.SessionRepository;
import com.computelink.repository.SettingsRepository;
import com.computelink.repository.WorkerRepository;
import com.computelink.websocket.SessionHub;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

@Component
public class CoordinatorKit {

    public static final int MAX_ATTEMPTS = 5;
    public static final int MAX_WORKERS = 100;
    public static final int MAX_JOBS = 50;

    private static final Pattern SESSION_ID = Pattern.compile("[0-9a-f]{32}");
    private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");

    private final SessionRepository sessions;
    private final WorkerRepository workers;
    private final SettingsRepository settings;
    private final EventLogRepository events;
    private final SessionHub hub;
    private final int backendPort;
    private final SecureRandom random = new SecureRandom();

    public CoordinatorKit(
            SessionRepository sessions,
            WorkerRepository workers,
            SettingsRepository settings,
            EventLogRepository events,
            SessionHub hub,
            @Value("${server.port:8080}") int backendPort
    ) {
        this.sessions = sessions;
        this.workers = workers;
        this.settings = settings;
        this.events = events;
        this.hub = hub;
        this.backendPort = backendPort;
    }

    public LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }

    public String iso(LocalDateTime value) {
        if (value == null) {
            return null;
        }
        return value.truncatedTo(ChronoUnit.MILLIS).format(ISO);
    }

    public String newId() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    public String newToken() {
        return newToken(32);
    }

    public String newToken(int bytes) {
        byte[] buffer = new byte[bytes];
        random.nextBytes(buffer);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(buffer);
    }

    public long randomSeed() {
        byte[] buffer = new byte[4];
        random.nextBytes(buffer);
        return ((buffer[0] & 0xFFL) << 24) | ((buffer[1] & 0xFFL) << 16) | ((buffer[2] & 0xFFL) << 8) | (buffer[3] & 0xFFL);
    }

    public String sha256(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable", exception);
        }
    }

    public boolean tokenOk(String storedHash, String token) {
        if (token == null || token.isBlank() || storedHash == null || storedHash.isBlank()) {
            return false;
        }
        byte[] expected = storedHash.getBytes(StandardCharsets.UTF_8);
        byte[] actual = sha256(token).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }

    public String cleanName(String value, String fallback, int limit) {
        if (value == null) {
            return fallback;
        }
        StringBuilder kept = new StringBuilder();
        for (int index = 0; index < value.length(); ) {
            int codePoint = value.codePointAt(index);
            if (!Character.isISOControl(codePoint)) {
                kept.appendCodePoint(codePoint);
            }
            index += Character.charCount(codePoint);
        }
        String collapsed = kept.toString().trim().replaceAll("\\s+", " ");
        if (collapsed.length() > limit) {
            collapsed = collapsed.substring(0, limit).trim();
        }
        return collapsed.isEmpty() ? fallback : collapsed;
    }

    public Settings settings() {
        return settings.findById(1).orElseGet(() -> {
            Settings row = new Settings();
            row.setId(1);
            return settings.save(row);
        });
    }

    public String requireSessionId(String sessionId) {
        if (sessionId == null || !SESSION_ID.matcher(sessionId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid session id");
        }
        return sessionId;
    }

    public Session requireSession(String sessionId) {
        return sessions.findById(requireSessionId(sessionId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "session not found"));
    }

    public Session requireMaster(String sessionId, String masterToken) {
        Session session = sessions.findById(requireSessionId(sessionId)).orElse(null);
        if (session == null || !tokenOk(session.getMasterTokenHash(), masterToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid master token");
        }
        return session;
    }

    public Worker requireWorker(String workerId, String token) {
        Worker worker = workerId == null ? null : workers.findById(workerId).orElse(null);
        if (worker == null || !tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        return worker;
    }

    public void log(Session session, String kind, String message) {
        log(session, kind, message, EventLog.INFO);
    }

    public void log(Session session, String kind, String message, String level) {
        EventLog event = new EventLog();
        event.setSession(session);
        event.setLevel(level);
        event.setKind(kind);
        event.setMessage(message.length() > 300 ? message.substring(0, 300) : message);
        event.setCreatedAt(now());
        events.save(event);
    }

    public void publish(String sessionId, String scope) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    hub.broadcast(sessionId, scope);
                }
            });
            return;
        }
        hub.broadcast(sessionId, scope);
    }

    public boolean socketConnected(String workerId) {
        return hub.workerConnected(workerId);
    }

    public void closeWorkerSockets(String workerId) {
        hub.closeWorker(workerId);
    }

    public Optional<Session> findInvitation(String token) {
        if (token == null || token.length() < 10) {
            return Optional.empty();
        }
        return sessions.findByJoinTokenHash(sha256(token));
    }

    public String joinUrl(String token, String lanIp) {
        String publicBase = System.getenv("COMPUTELINK_PUBLIC_FRONTEND_URL");
        if (publicBase != null && !publicBase.isBlank()) {
            String base = publicBase.trim().replaceAll("/+$", "");
            return base + "/join/" + token;
        }
        String host = lanIp.contains(":") && !lanIp.startsWith("[") ? "[" + lanIp + "]" : lanIp;
        return "http://" + host + ":" + frontendPort() + "/join/" + token;
    }

    public String lanIp() {
        String publicFrontend = System.getenv("COMPUTELINK_PUBLIC_FRONTEND_URL");
        if (publicFrontend != null && !publicFrontend.isBlank()) {
            try {
                java.net.URI uri = java.net.URI.create(publicFrontend.trim());
                if (uri.getHost() != null && !uri.getHost().isBlank()) {
                    return uri.getHost();
                }
            } catch (IllegalArgumentException ignored) {
                // Fall through to LAN detection.
            }
        }
        String forced = System.getenv("SWARM_LAN_IP");
        if (forced != null && !forced.isBlank()) {
            return forced.trim();
        }
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.connect(InetAddress.getByName("8.8.8.8"), 80);
            return socket.getLocalAddress().getHostAddress();
        } catch (Exception exception) {
            return "127.0.0.1";
        }
    }

    public int frontendPort() {
        String raw = System.getenv("SWARM_FRONTEND_PORT");
        if (raw == null || raw.isBlank()) {
            return 5173;
        }
        try {
            int port = Integer.parseInt(raw.trim());
            if (port >= 1 && port <= 65535) {
                return port;
            }
        } catch (NumberFormatException exception) {
            throw new IllegalStateException("SWARM_FRONTEND_PORT is out of range");
        }
        throw new IllegalStateException("SWARM_FRONTEND_PORT is out of range");
    }

    public int backendPort() {
        return backendPort;
    }
}
