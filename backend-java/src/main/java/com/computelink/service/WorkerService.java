package com.computelink.service;

import com.computelink.domain.Session;
import com.computelink.domain.SessionMember;
import com.computelink.domain.Settings;
import com.computelink.domain.User;
import com.computelink.domain.Worker;
import com.computelink.domain.WorkerTelemetry;
import com.computelink.dto.Wire;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.repository.WorkerRepository;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WorkerService {

    static final String WORK_DESCRIPTION =
            "Each task is a fixed 32-bit hash chain, one Mandelbrot tile, or a sum of squares. "
                    + "The steps run in a Web Worker on this device. The coordinator checks a hash chain in full, "
                    + "and checks a Mandelbrot tile by its checksum plus a sample of pixels. It stores the pixels this browser computed. "
                    + "Workers never download or run arbitrary code.";

    static final String CONSENT_TEXT =
            "Joining lets this browser spend CPU time on those tasks while this page stays open. "
                    + "You can pause or leave at any time. The page reports logical processors, a device-memory hint "
                    + "when the browser provides one, a short benchmark, and real task times. "
                    + "It cannot read exact CPU utilization or free RAM.";

    private static final Set<String> DEVICE_TYPES = Set.of("desktop", "mobile", "tablet", "unknown");

    private final CoordinatorKit kit;
    private final WorkerRepository workers;
    private final SessionMemberRepository members;
    private final AccountService accounts;
    private final TaskService tasks;

    public WorkerService(
            CoordinatorKit kit,
            WorkerRepository workers,
            SessionMemberRepository members,
            AccountService accounts,
            TaskService tasks
    ) {
        this.kit = kit;
        this.workers = workers;
        this.members = members;
        this.accounts = accounts;
        this.tasks = tasks;
    }

    @Transactional
    public Wire.JoinInfo joinInfo(String sessionId, String joinToken) {
        Session session = kit.requireSession(sessionId);
        rejectJoin(session, joinToken);
        int connected = 0;
        for (Worker worker : workers.findBySession_IdOrderByJoinedAtAsc(session.getId())) {
            String status = statusOf(worker);
            if ("online".equals(status) || "paused".equals(status)) {
                connected++;
            }
        }
        return new Wire.JoinInfo(
                session.getId(),
                session.getName(),
                session.getDescription(),
                session.getStatus(),
                WORK_DESCRIPTION,
                CONSENT_TEXT,
                connected,
                kit.iso(session.getJoinTokenExpiresAt())
        );
    }

    @Transactional(readOnly = true)
    public Wire.JoinInfo invitation(String token) {
        Session session = openInvitation(token);
        return joinInfo(session.getId(), token);
    }

    @Transactional(readOnly = true)
    public Wire.MembershipView membership(String invitationToken, String userToken) {
        Session session = openInvitation(invitationToken);
        User user = accounts.requireUser(userToken);
        return membershipView(session, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.JoinResult reconnect(String sessionId, String joinToken, String userToken) {
        Session session = kit.requireSession(sessionId);
        rejectJoin(session, joinToken);
        User user = accounts.requireUser(userToken);
        SessionMember member = members.findBySession_IdAndUser_Id(session.getId(), user.getId()).orElse(null);
        if (member == null || member.getWorkerId() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Join this session before reconnecting.");
        }
        if (member.getRemovedAt() != null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You were removed from this session.");
        }
        Worker worker = workers.lockById(member.getWorkerId()).orElse(null);
        if (worker == null || worker.getLeftAt() != null || !worker.getSession().getId().equals(session.getId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You left this session. Join again to participate.");
        }
        String workerToken = kit.newToken();
        worker.setWorkerTokenHash(kit.sha256(workerToken));
        LocalDateTime now = kit.now();
        if (touch(worker, now)) {
            kit.log(session, "worker.online", worker.getDisplayName() + " reconnected");
        }
        kit.publish(session.getId(), "workers");
        Settings prefs = kit.settings();
        return new Wire.JoinResult(
                worker.getId(),
                workerToken,
                worker.getDisplayName(),
                session.getStatus(),
                prefs.getHeartbeatIntervalS(),
                prefs.getBenchmarkIters()
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.JoinResult join(String sessionId, Wire.JoinRequest request, String userToken) {
        Session session = kit.requireSession(sessionId);
        rejectJoin(session, request.token());
        if (workers.countBySession_Id(session.getId()) >= CoordinatorKit.MAX_WORKERS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "session worker limit reached");
        }
        User user = userToken == null || userToken.isBlank() ? null : accounts.requireUser(userToken);
        if (user != null && !Boolean.TRUE.equals(request.consent())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Participation consent is required.");
        }
        SessionMember member = user == null ? null : members.findBySession_IdAndUser_Id(session.getId(), user.getId()).orElse(null);
        if (member != null && member.getRemovedAt() != null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You were removed from this session.");
        }
        if (member != null && member.getWorkerId() != null) {
            Worker previous = workers.findById(member.getWorkerId()).orElse(null);
            if (previous != null && previous.getLeftAt() == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "You are already a participant in this session.");
            }
        }
        long activeWorkers = workers.countBySession_IdAndLeftAtIsNull(session.getId());
        if (session.getMaxParticipants() != null && activeWorkers >= session.getMaxParticipants()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session participant limit reached");
        }
        checkDevice(request.deviceType());
        LocalDateTime now = kit.now();
        Settings prefs = kit.settings();
        String workerId = kit.newId();
        String workerToken = kit.newToken();
        Worker worker = new Worker();
        worker.setId(workerId);
        worker.setSession(session);
        worker.setDisplayName(kit.cleanName(request.displayName(), "Worker " + workerId.substring(0, 4), 40));
        worker.setPaused(false);
        worker.setConnected(true);
        worker.setWorkerTokenHash(kit.sha256(workerToken));
        worker.setLastSeenAt(now);
        worker.setMissedHeartbeats(0);
        worker.setJoinedAt(now);
        worker.setUserAgent(clip(request.userAgent(), 300));
        worker.setBrowser(clip(request.browser(), 40));
        worker.setDeviceType(request.deviceType() == null || request.deviceType().isBlank() ? "unknown" : request.deviceType());
        worker.setHardwareConcurrency(request.hardwareConcurrency());
        worker.setDeviceMemoryGb(request.deviceMemoryGb());
        worker.setContributionLimit(request.contributionLimit());
        worker.setGpuAvailable(Boolean.TRUE.equals(request.gpuAvailable()));
        workers.save(worker);
        if (user != null) {
            if (member == null) {
                member = new SessionMember();
                member.setId(kit.newId());
                member.setSession(session);
                member.setUser(user);
                member.setRole(SessionMember.CONTRIBUTOR);
                member.setCreatedAt(now);
            }
            member.setWorkerId(worker.getId());
            member.setConsentedAt(now);
            members.save(member);
        }
        telemetry(worker, "join", now);
        kit.log(session, "worker.joined", worker.getDisplayName() + " joined" + capabilityPhrase(worker));
        kit.publish(session.getId(), "workers");
        return new Wire.JoinResult(
                worker.getId(),
                workerToken,
                worker.getDisplayName(),
                session.getStatus(),
                prefs.getHeartbeatIntervalS(),
                prefs.getBenchmarkIters()
        );
    }

    @Transactional(readOnly = true)
    public List<Wire.WorkerView> list(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return workers.findBySession_IdOrderByJoinedAtAsc(sessionId).stream().map(this::view).toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.HeartbeatView heartbeat(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        boolean reconnected = touch(worker, now);
        if (reconnected) {
            kit.log(worker.getSession(), "worker.online", worker.getDisplayName() + " heartbeat resumed");
            kit.publish(worker.getSession().getId(), "workers");
        }
        return new Wire.HeartbeatView(
                true,
                statusOf(worker),
                worker.getMissedHeartbeats(),
                prefs.getHeartbeatIntervalS(),
                worker.getSession().getStatus(),
                kit.iso(now),
                cap(prefs, worker),
                (int) tasks.completedAttempts(worker.getId())
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView capabilities(String workerId, String token, Wire.CapabilityRequest request) {
        Worker worker = lockedWorker(workerId, token);
        checkDevice(request.deviceType());
        apply(worker, request);
        LocalDateTime now = kit.now();
        touch(worker, now);
        String note = request.benchmarkMs() != null ? "benchmark" : "capabilities";
        telemetry(worker, note, now, request);
        if (request.benchmarkMs() != null) {
            kit.log(
                    worker.getSession(),
                    "worker.benchmark",
                    worker.getDisplayName() + " benchmark finished in " + Math.round(request.benchmarkMs()) + " ms"
            );
        }
        if (request.gpuBenchmarkMs() != null) {
            kit.log(
                    worker.getSession(),
                    "worker.gpu_benchmark",
                    worker.getDisplayName() + " GPU benchmark finished in " + Math.round(request.gpuBenchmarkMs()) + " ms"
            );
        }
        kit.publish(worker.getSession().getId(), "workers");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView pause(String workerId, String token) {
        Worker worker = lockedWorker(workerId, token);
        LocalDateTime now = kit.now();
        touch(worker, now);
        if (!worker.isPaused()) {
            worker.setPaused(true);
            kit.log(worker.getSession(), "worker.paused", worker.getDisplayName() + " paused computing");
        }
        tasks.releaseWorker(worker, now, "worker paused");
        kit.publish(worker.getSession().getId(), "all");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView resume(String workerId, String token) {
        Worker worker = lockedWorker(workerId, token);
        touch(worker, kit.now());
        if (worker.isPaused()) {
            worker.setPaused(false);
            kit.log(worker.getSession(), "worker.resumed", worker.getDisplayName() + " resumed computing");
        }
        kit.publish(worker.getSession().getId(), "workers");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView leave(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() == null) {
            LocalDateTime now = kit.now();
            worker.setLeftAt(now);
            worker.setPaused(true);
            worker.setConnected(false);
            tasks.releaseWorker(worker, now, "worker left");
            kit.log(worker.getSession(), "worker.left", worker.getDisplayName() + " left the session");
            kit.publish(worker.getSession().getId(), "all");
        }
        return view(worker);
    }

    public Wire.WorkerView view(Worker worker) {
        return new Wire.WorkerView(
                worker.getId(),
                worker.getSession().getId(),
                worker.getDisplayName(),
                statusOf(worker),
                kit.socketConnected(worker.getId()) && worker.getLeftAt() == null,
                worker.isPaused(),
                worker.getMissedHeartbeats(),
                kit.iso(worker.getLastSeenAt()),
                kit.iso(worker.getJoinedAt()),
                kit.iso(worker.getLeftAt()),
                worker.getBrowser(),
                worker.getDeviceType(),
                worker.getUserAgent(),
                worker.getHardwareConcurrency(),
                worker.getDeviceMemoryGb(),
                worker.getBenchmarkMs(),
                worker.getLastTaskMs(),
                worker.isGpuAvailable()
        );
    }

    @Transactional(readOnly = true)
    public List<Wire.ParticipantView> participants(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return members.findBySession_IdOrderByCreatedAtAsc(sessionId).stream()
                .map(member -> new Wire.ParticipantView(
                        member.getUser().getId(),
                        member.getUser().getEmail(),
                        member.getUser().getDisplayName(),
                        member.getRole(),
                        member.getWorkerId(),
                        kit.iso(member.getConsentedAt()),
                        kit.iso(member.getRemovedAt())
                ))
                .toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ParticipantView removeParticipant(String sessionId, String masterToken, String userId) {
        kit.requireMaster(sessionId, masterToken);
        SessionMember member = members.findBySession_IdAndUser_Id(sessionId, userId).orElse(null);
        if (member == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "participant not found");
        }
        if (SessionMember.OWNER.equals(member.getRole())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "the session owner cannot be removed");
        }
        if (member.getRemovedAt() == null) {
            LocalDateTime now = kit.now();
            member.setRemovedAt(now);
            if (member.getWorkerId() != null) {
                Worker worker = workers.lockById(member.getWorkerId()).orElse(null);
                if (worker != null && worker.getLeftAt() == null) {
                    worker.setLeftAt(now);
                    worker.setConnected(false);
                    worker.setPaused(true);
                    tasks.releaseWorker(worker, now, "removed by owner");
                }
            }
            kit.log(member.getSession(), "participant.removed", member.getUser().getDisplayName() + " was removed");
            kit.publish(sessionId, "all");
        }
        return new Wire.ParticipantView(
                member.getUser().getId(),
                member.getUser().getEmail(),
                member.getUser().getDisplayName(),
                member.getRole(),
                member.getWorkerId(),
                kit.iso(member.getConsentedAt()),
                kit.iso(member.getRemovedAt())
        );
    }

    private static int cap(Settings prefs, Worker worker) {
        int limit = Math.max(1, prefs.getMaxInflight());
        if (worker.getContributionLimit() != null) {
            limit = Math.min(limit, Math.max(1, worker.getContributionLimit()));
        }
        return limit;
    }

    public static String statusOf(Worker worker) {
        if (worker.getLeftAt() != null) {
            return "left";
        }
        if (!worker.isConnected()) {
            return "offline";
        }
        if (worker.isPaused()) {
            return "paused";
        }
        return "online";
    }

    boolean touch(Worker worker, LocalDateTime now) {
        boolean reconnected = !worker.isConnected();
        worker.setLastSeenAt(now);
        worker.setMissedHeartbeats(0);
        worker.setConnected(true);
        return reconnected;
    }

    private Worker lockedWorker(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        return worker;
    }

    public Session requireInvitation(String token) {
        return openInvitation(token);
    }

    private Session openInvitation(String token) {
        Session session = kit.findInvitation(token).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "This invitation does not exist or has been revoked."));
        if (session.getJoinTokenExpiresAt().isBefore(kit.now())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "This invitation has expired.");
        }
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session has stopped and is not accepting contributors.");
        }
        if (Session.COMPLETED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session is completed and is not accepting contributors.");
        }
        return session;
    }

    private Wire.MembershipView membershipView(Session session, User user) {
        SessionMember member = members.findBySession_IdAndUser_Id(session.getId(), user.getId()).orElse(null);
        String state = "none";
        Worker worker = null;
        if (member != null && member.getRemovedAt() != null) {
            state = "removed";
        } else if (member != null && member.getWorkerId() != null) {
            Worker linked = workers.findById(member.getWorkerId()).orElse(null);
            if (linked != null && linked.getLeftAt() == null) {
                state = "active";
                worker = linked;
            } else {
                state = "left";
            }
        }
        Settings prefs = kit.settings();
        int completed = worker == null ? 0 : (int) tasks.completedAttempts(worker.getId());
        return new Wire.MembershipView(
                session.getId(),
                session.getName(),
                session.getStatus(),
                state,
                worker == null ? null : worker.getId(),
                worker == null ? null : worker.getDisplayName(),
                worker != null && worker.isPaused(),
                prefs.getHeartbeatIntervalS(),
                prefs.getBenchmarkIters(),
                worker == null ? null : worker.getBenchmarkMs(),
                completed
        );
    }

    private void rejectJoin(Session session, String token) {
        boolean badToken = !kit.tokenOk(session.getJoinTokenHash(), token);
        boolean expired = session.getJoinTokenExpiresAt().isBefore(kit.now());
        if (badToken || expired) {
            if (!Session.STOPPED.equals(session.getStatus())) {
                kit.log(session, "session.join_rejected", "Rejected a join attempt", "warn");
            }
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid or expired join link");
        }
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session has stopped and is not accepting contributors.");
        }
        if (Session.COMPLETED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session is completed and is not accepting contributors.");
        }
    }

    private void apply(Worker worker, Wire.CapabilityRequest request) {
        if (request.hardwareConcurrency() != null) {
            worker.setHardwareConcurrency(request.hardwareConcurrency());
        }
        if (request.deviceMemoryGb() != null) {
            worker.setDeviceMemoryGb(request.deviceMemoryGb());
        }
        if (request.benchmarkMs() != null) {
            worker.setBenchmarkMs(request.benchmarkMs());
        }
        if (request.lastTaskMs() != null) {
            worker.setLastTaskMs(request.lastTaskMs());
        }
        if (request.userAgent() != null) {
            worker.setUserAgent(clip(request.userAgent(), 300));
        }
        if (request.browser() != null) {
            worker.setBrowser(clip(request.browser(), 40));
        }
        if (request.deviceType() != null) {
            worker.setDeviceType(request.deviceType());
        }
        if (request.gpuAvailable() != null) {
            worker.setGpuAvailable(request.gpuAvailable());
        }
    }

    private void telemetry(Worker worker, String note, LocalDateTime now) {
        telemetry(worker, note, now, null);
    }

    private void telemetry(Worker worker, String note, LocalDateTime now, Wire.CapabilityRequest request) {
        WorkerTelemetry row = new WorkerTelemetry();
        row.setWorker(worker);
        row.setHardwareConcurrency(worker.getHardwareConcurrency());
        row.setDeviceMemoryGb(worker.getDeviceMemoryGb());
        row.setBenchmarkMs(worker.getBenchmarkMs());
        row.setLastTaskMs(worker.getLastTaskMs());
        row.setUserAgent(worker.getUserAgent());
        row.setBrowser(worker.getBrowser());
        row.setDeviceType(worker.getDeviceType());
        row.setNote(note);
        row.setProfileVersion(1);
        if (request != null) {
            row.setJsHeapMb(request.jsHeapMb());
            row.setGpuAdapter(request.gpuAdapter() == null ? null : clip(request.gpuAdapter(), 120));
            row.setCoordinatorRttMs(request.coordinatorRttMs());
            if (request.profileVersion() != null) {
                row.setProfileVersion(request.profileVersion());
            }
            row.setGpuBenchmarkMs(request.gpuBenchmarkMs());
        }
        row.setRecordedAt(now);
        tasks.saveTelemetry(row);
    }

    private static void checkDevice(String deviceType) {
        if (deviceType != null && !deviceType.isBlank() && !DEVICE_TYPES.contains(deviceType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported device type");
        }
    }

    private static String clip(String value, int limit) {
        if (value == null) {
            return "";
        }
        return value.length() <= limit ? value : value.substring(0, limit);
    }

    private static String capabilityPhrase(Worker worker) {
        StringBuilder phrase = new StringBuilder();
        if (worker.getHardwareConcurrency() != null) {
            phrase.append(worker.getHardwareConcurrency()).append(" logical processors reported");
        }
        if (worker.getDeviceMemoryGb() != null) {
            if (!phrase.isEmpty()) {
                phrase.append(", ");
            }
            phrase.append("device memory hint ").append(trimNumber(worker.getDeviceMemoryGb())).append(" GB");
        }
        if (worker.getBrowser() != null && !worker.getBrowser().isBlank()) {
            if (!phrase.isEmpty()) {
                phrase.append(", ");
            }
            phrase.append(worker.getBrowser());
        }
        return phrase.isEmpty() ? "" : " (" + phrase + ")";
    }

    private static String trimNumber(double value) {
        if (value == Math.rint(value)) {
            return Long.toString((long) value);
        }
        return Double.toString(value);
    }
}
