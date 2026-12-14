package com.computelink.service;

import com.computelink.domain.EventLog;
import com.computelink.domain.Session;
import com.computelink.domain.SessionMember;
import com.computelink.domain.Settings;
import com.computelink.domain.Task;
import com.computelink.domain.User;
import com.computelink.domain.Worker;
import com.computelink.dto.CreateSessionRequest;
import com.computelink.dto.CreatedSessionResponse;
import com.computelink.dto.SessionResponse;
import com.computelink.dto.Wire;
import com.computelink.repository.EventLogRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.repository.SessionRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.WorkerRepository;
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
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SessionService {

    private static final String NAME_FALLBACK = "ComputeLink session";
    private static final Pattern SESSION_ID = Pattern.compile("[0-9a-f]{32}");
    private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");
    private static final List<String> TASK_STATUSES = List.of(
            Task.PENDING,
            Task.ASSIGNED,
            Task.RUNNING,
            Task.COMPLETED,
            Task.FAILED,
            Task.REQUEUED
    );

    private final SessionRepository sessions;
    private final WorkerRepository workers;
    private final JobRepository jobs;
    private final TaskRepository tasks;
    private final EventLogRepository events;
    private final SessionMemberRepository members;
    private final CoordinatorKit kit;
    private final AccountService accounts;
    private final AiAdvisor advisor;
    private final SecureRandom random = new SecureRandom();

    public SessionService(
            SessionRepository sessions,
            WorkerRepository workers,
            JobRepository jobs,
            TaskRepository tasks,
            EventLogRepository events,
            SessionMemberRepository members,
            CoordinatorKit kit,
            AccountService accounts,
            AiAdvisor advisor
    ) {
        this.sessions = sessions;
        this.workers = workers;
        this.jobs = jobs;
        this.tasks = tasks;
        this.events = events;
        this.members = members;
        this.kit = kit;
        this.accounts = accounts;
        this.advisor = advisor;
    }

    @Transactional
    public CreatedSessionResponse create(CreateSessionRequest request, String userToken) {
        User owner = userToken == null || userToken.isBlank() ? null : accounts.requireUser(userToken);
        LocalDateTime now = now();
        String masterToken = newToken();
        String joinToken = newToken();
        Session session = new Session();
        session.setId(newId());
        session.setName(cleanName(request.name(), NAME_FALLBACK, 60));
        session.setDescription(cleanName(request.description(), "", 160));
        session.setStatus(Session.CREATED);
        session.setJoinTokenHash(sha256(joinToken));
        session.setJoinTokenExpiresAt(now.plusHours(kit.settings().getJoinTokenTtlHours()));
        session.setMasterTokenHash(sha256(masterToken));
        session.setCreatedAt(now);
        session.setOwner(owner);
        session.setMaxParticipants(request.maxParticipants());
        sessions.save(session);
        if (owner != null) {
            SessionMember member = new SessionMember();
            member.setId(newId());
            member.setSession(session);
            member.setUser(owner);
            member.setRole(SessionMember.OWNER);
            member.setCreatedAt(now);
            members.save(member);
        }
        log(session, "session.created", "Session " + session.getName() + " created");
        kit.publish(session.getId(), "session");
        String lanIp = lanIp();
        return new CreatedSessionResponse(
                toResponse(session),
                masterToken,
                kit.joinUrl(joinToken, lanIp),
                lanIp,
                iso(session.getJoinTokenExpiresAt())
        );
    }

    @Transactional(readOnly = true)
    public SessionResponse get(String sessionId, String masterToken) {
        return toResponse(requireMaster(sessionId, masterToken));
    }

    @Transactional
    public SessionResponse start(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (Session.COMPLETED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is completed");
        }
        if (Session.PAUSED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is paused");
        }
        if (!Session.ACTIVE.equals(session.getStatus())) {
            LocalDateTime now = now();
            session.setStatus(Session.ACTIVE);
            if (session.getStartedAt() == null) {
                session.setStartedAt(now);
            }
            session.setStoppedAt(null);
            log(session, "session.started", "Session started");
            kit.publish(session.getId(), "session");
        }
        return toResponse(session);
    }

    @Transactional
    public SessionResponse pause(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (!Session.ACTIVE.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is not active");
        }
        session.setStatus(Session.PAUSED);
        log(session, "session.paused", "Session paused");
        kit.publish(session.getId(), "session");
        return toResponse(session);
    }

    @Transactional
    public SessionResponse resume(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (!Session.PAUSED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is not paused");
        }
        session.setStatus(Session.ACTIVE);
        log(session, "session.resumed", "Session resumed");
        kit.publish(session.getId(), "session");
        return toResponse(session);
    }

    @Transactional
    public SessionResponse complete(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (!Session.ACTIVE.equals(session.getStatus()) && !Session.PAUSED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session cannot be completed");
        }
        session.setStatus(Session.COMPLETED);
        log(session, "session.completed", "Session completed");
        kit.publish(session.getId(), "session");
        return toResponse(session);
    }

    @Transactional(readOnly = true)
    public List<Wire.MemberSessionView> listForUser(String userToken) {
        User user = accounts.requireUser(userToken);
        List<Wire.MemberSessionView> views = new ArrayList<>();
        for (SessionMember member : members.findByUser_IdOrderByCreatedAtAsc(user.getId())) {
            if (member.getRemovedAt() != null) {
                continue;
            }
            SessionResponse response = toResponse(member.getSession());
            views.add(new Wire.MemberSessionView(
                    response.id(),
                    response.name(),
                    response.description(),
                    response.status(),
                    member.getRole(),
                    response.connectedWorkers() + response.offlineWorkers(),
                    response.connectedWorkers(),
                    response.offlineWorkers(),
                    response.jobCount(),
                    count(response, Task.PENDING) + count(response, Task.REQUEUED),
                    count(response, Task.RUNNING) + count(response, Task.ASSIGNED),
                    count(response, Task.COMPLETED),
                    count(response, Task.FAILED)
            ));
        }
        return views;
    }

    @Transactional
    public SessionResponse stop(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (Session.COMPLETED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is completed");
        }
        if (!Session.STOPPED.equals(session.getStatus())) {
            session.setStatus(Session.STOPPED);
            session.setStoppedAt(now());
            log(session, "session.stopped", "Session stopped");
            kit.publish(session.getId(), "session");
        }
        return toResponse(session);
    }

    @Transactional
    public Wire.JoinLinkView rotate(String sessionId, String masterToken) {
        Session session = requireMaster(sessionId, masterToken);
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is stopped");
        }
        if (Session.COMPLETED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is completed");
        }
        String joinToken = newToken();
        session.setJoinTokenHash(sha256(joinToken));
        session.setJoinTokenExpiresAt(now().plusHours(kit.settings().getJoinTokenTtlHours()));
        log(session, "session.join_rotated", "Join link rotated");
        kit.publish(session.getId(), "session");
        String lanIp = lanIp();
        return new Wire.JoinLinkView(kit.joinUrl(joinToken, lanIp), lanIp, iso(session.getJoinTokenExpiresAt()));
    }

    @Transactional(readOnly = true)
    public Wire.SettingsView settings() {
        return settingsView(kit.settings());
    }

    @Transactional
    public Wire.SettingsView updateSettings(String sessionId, String masterToken, Wire.SettingsRequest request) {
        Session session = requireMaster(sessionId, masterToken);
        if (request.heartbeatTimeoutS() < request.heartbeatIntervalS() * 3) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "heartbeat timeout must cover at least 3 intervals");
        }
        Settings row = kit.settings();
        row.setHeartbeatIntervalS(request.heartbeatIntervalS());
        row.setHeartbeatTimeoutS(request.heartbeatTimeoutS());
        row.setLeaseS(request.leaseS());
        row.setJoinTokenTtlHours(request.joinTokenTtlHours());
        row.setMaxChunk(request.maxChunk());
        row.setMaxTasksPerJob(request.maxTasksPerJob());
        row.setBenchmarkIters(request.benchmarkIters());
        row.setMaxInflight(request.maxInflight());
        log(session, "settings.updated", "Coordinator settings updated");
        kit.publish(session.getId(), "session");
        return settingsView(row);
    }

    @Transactional
    public Wire.ScheduleModeView setScheduleMode(String sessionId, String masterToken, String mode) {
        Session session = requireMaster(sessionId, masterToken);
        String normalized = Schedule.normalize(mode);
        Settings row = kit.settings();
        row.setSchedulerMode(normalized);
        log(session, "schedule.mode", "Scheduler mode set to " + normalized);
        kit.publish(session.getId(), "session");
        return effectiveScheduleMode();
    }

    @Transactional(readOnly = true)
    public Wire.ScheduleModeView scheduleMode(String sessionId, String masterToken) {
        requireMaster(sessionId, masterToken);
        return effectiveScheduleMode();
    }

    @Transactional(readOnly = true)
    public Wire.ScheduleModeView effectiveScheduleMode() {
        Settings row = kit.settings();
        if (row.getSchedulerMode() != null && !row.getSchedulerMode().isBlank()) {
            return new Wire.ScheduleModeView(
                    Schedule.normalize(row.getSchedulerMode()),
                    "settings",
                    "Override stored in coordinator settings."
            );
        }
        return new Wire.ScheduleModeView(advisor.mode(), "env", "Using COMPUTELINK_SCHEDULER / process default.");
    }

    @Transactional(readOnly = true)
    public Wire.ConfigView config() {
        Wire.ScheduleModeView mode = effectiveScheduleMode();
        return new Wire.ConfigView(
                lanIp(),
                frontendPort(),
                kit.backendPort(),
                "Share the join URL that uses this LAN address. localhost only opens on the master computer. "
                        + "Other devices must be on the same Wi-Fi. Set SWARM_LAN_IP if the detected address is not your Wi-Fi interface. "
                        + "Allow incoming connections for Node if macOS asks.",
                mode.mode()
        );
    }

    private Session requireMaster(String sessionId, String masterToken) {
        Session session = sessions.findById(requireId(sessionId)).orElse(null);
        if (session == null || !tokenOk(session.getMasterTokenHash(), masterToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid master token");
        }
        return session;
    }

    private static Wire.SettingsView settingsView(Settings row) {
        return new Wire.SettingsView(
                row.getHeartbeatIntervalS(),
                row.getHeartbeatTimeoutS(),
                row.getLeaseS(),
                row.getJoinTokenTtlHours(),
                row.getMaxChunk(),
                row.getMaxTasksPerJob(),
                row.getBenchmarkIters(),
                row.getMaxInflight(),
                row.getSchedulerMode()
        );
    }

    private static int count(SessionResponse response, String status) {
        Integer value = response.taskCounts().get(status);
        return value == null ? 0 : value;
    }

    private static String requireId(String sessionId) {
        if (sessionId == null || !SESSION_ID.matcher(sessionId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid session id");
        }
        return sessionId;
    }

    private SessionResponse toResponse(Session session) {
        int available = 0;
        int paused = 0;
        int offline = 0;
        int left = 0;
        for (Worker worker : workers.findBySession_IdOrderByJoinedAtAsc(session.getId())) {
            if (worker.getLeftAt() != null) {
                left++;
            } else if (!worker.isConnected()) {
                offline++;
            } else if (worker.isPaused()) {
                paused++;
            } else {
                available++;
            }
        }
        Map<String, Integer> taskCounts = new LinkedHashMap<>();
        for (String status : TASK_STATUSES) {
            taskCounts.put(status, 0);
        }
        for (Task task : tasks.findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(session.getId())) {
            taskCounts.merge(task.getStatus(), 1, Integer::sum);
        }
        return new SessionResponse(
                session.getId(),
                session.getName(),
                session.getDescription(),
                session.getStatus(),
                iso(session.getCreatedAt()),
                iso(session.getStartedAt()),
                iso(session.getStoppedAt()),
                iso(session.getJoinTokenExpiresAt()),
                available + paused,
                available,
                paused,
                offline,
                left,
                (int) jobs.countBySession_Id(session.getId()),
                taskCounts
        );
    }

    private void log(Session session, String kind, String message) {
        EventLog event = new EventLog();
        event.setSession(session);
        event.setLevel(EventLog.INFO);
        event.setKind(kind);
        event.setMessage(message);
        event.setCreatedAt(now());
        events.save(event);
    }

    private static boolean tokenOk(String storedHash, String token) {
        if (token == null || token.isBlank() || storedHash == null || storedHash.isBlank()) {
            return false;
        }
        byte[] expected = storedHash.getBytes(StandardCharsets.UTF_8);
        byte[] actual = sha256(token).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }

    private static String sha256(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable", exception);
        }
    }

    private String newToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String newId() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private static String cleanName(String value, String fallback, int limit) {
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

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }

    private static String iso(LocalDateTime value) {
        if (value == null) {
            return null;
        }
        return value.truncatedTo(ChronoUnit.MILLIS).format(ISO);
    }

    private static int frontendPort() {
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

    private static String lanIp() {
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
}
