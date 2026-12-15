import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "../api";
import {
  canClaimWork,
  connectionLabel,
  connectionState,
  headline,
  restoreAction,
  resumeFrom,
  workState,
} from "../contributor";
import { assessDevice, readDevice, type DeviceInfo } from "../device";
import { formatMs, shortId } from "../format";
import {
  clearActiveWork,
  clearCheckpoint,
  discardLocalWork,
  drainResults,
  getRecoverySnapshot,
  getSyncStats,
  loadCheckpoint,
  queueResult,
  refreshWorkLock,
  releaseWorkLock,
  recordLocalChunk,
  saveActiveWork,
  saveCheckpoint,
  syncCheckpoint,
  tryAcquireWorkLock,
  type RecoverySnapshot,
  type SyncStats,
} from "../offline";
import {
  Cancelled,
  runHashChain,
  runImageProcessing,
  runMandelbrot,
  runMonteCarloPi,
  runRender3d,
  runSumSquares,
  runVideoProcessing,
} from "../runTask";
import { releaseWakeLock, requestWakeLock } from "../wakeLock";
import { openSocket, type SocketState } from "../socket";
import {
  clearAccount,
  clearTask,
  clearWorker,
  loadAccount,
  loadTask,
  loadWorker,
  loadWorkerPrefs,
  saveWorker,
  saveWorkerPrefs,
  type Account,
  type WorkerCreds,
} from "../storage";
import type { ClaimedTask, JoinInfo, JoinResult, Membership, Offer, SessionStatus, WorkItem, WorkerStatus } from "../types";
import { ContributorWorkspace } from "../contributor/Workspace";
import type { ResultPreview } from "../contributor/LiveWorkspace";
import { backendOrigin } from "../origin";
import { AccountForm } from "./AccountForm";
import { BrandMark, Button, Field, inputClass } from "../ui";

type Participation = "active" | "paused";
type Gate = "loading" | "ready" | "removed";

export function Join({ sessionId: routeSessionId, token }: { sessionId: string; token: string }) {
  const [sessionId, setSessionId] = useState(routeSessionId);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [infoError, setInfoError] = useState("");
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [gate, setGate] = useState<Gate>("loading");
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [account, setAccount] = useState<Account | null>(() => loadAccount());
  const [contributionLimit, setContributionLimit] = useState(1);
  const [prefs, setPrefs] = useState(loadWorkerPrefs);
  const [joining, setJoining] = useState(false);
  const [creds, setCreds] = useState<WorkerCreds | null>(null);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<string[]>([]);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("created");
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus>("online");
  const [participation, setParticipation] = useState<Participation>("active");
  const [socketState, setSocketState] = useState<SocketState>("connecting");
  const [heartbeatAt, setHeartbeatAt] = useState("");
  const [heartbeatReady, setHeartbeatReady] = useState(false);
  const [heartbeatFailed, setHeartbeatFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [current, setCurrent] = useState<ClaimedTask | null>(null);
  const [fraction, setFraction] = useState(0);
  const [benchmarkMs, setBenchmarkMs] = useState<number | null>(null);
  const [device, setDevice] = useState<DeviceInfo>(() => readDevice());
  const [completed, setCompleted] = useState(0);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [history, setHistory] = useState<WorkItem[]>([]);
  const [recovery, setRecovery] = useState<RecoverySnapshot | null>(null);
  const [syncStats, setSyncStats] = useState<SyncStats | null>(null);
  const [resultPreview, setResultPreview] = useState<ResultPreview | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [lastCheckpointAt, setLastCheckpointAt] = useState<string | null>(null);
  const [inviteRetry, setInviteRetry] = useState(0);
  const contributingRef = useRef(false);
  const tabIdRef = useRef(`tab-${Math.random().toString(36).slice(2, 10)}`);
  const holdRecoveryRef = useRef(false);
  const credsRef = useRef(creds);
  credsRef.current = creds;
  const accountRef = useRef(account);
  accountRef.current = account;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const ctrl = useRef<{
    pause: () => Promise<void>;
    resume: () => Promise<void>;
    leave: () => Promise<void>;
    resumeRecovery: () => Promise<void>;
    synchronizeNow: () => Promise<void>;
    discardRecovery: () => Promise<void>;
  } | null>(null);
  const humanDone = useRef<(() => void) | null>(null);
  const rotations = useRef(0);

  useEffect(() => {
    document.title = "SWARM AI · Contributor";
  }, []);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setLoadingInfo(false);
      setInfoError("Open the invitation link from the owner. A session id alone is not enough.");
      return;
    }
    let alive = true;
    setLoadingInfo(true);
    setInfoError("");
    const pending = routeSessionId ? api.joinInfo(routeSessionId, token) : api.invitation(token);
    pending
      .then((next) => {
        if (!alive) return;
        setSessionId(next.session_id);
        setInfo(next);
        setSessionStatus(next.status);
      })
      .catch((caught: unknown) => {
        if (!alive) return;
        const message = caught instanceof Error ? caught.message : "Could not open this invitation.";
        setInfoError(message);
      })
      .finally(() => {
        if (alive) setLoadingInfo(false);
      });
    return () => {
      alive = false;
    };
  }, [routeSessionId, token, inviteRetry]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    void api.invitationOffers(token, account?.token).then((rows) => {
      if (!alive) return;
      setOffers(rows);
      contributingRef.current = rows.some((row) => row.contributing && row.eligible);
    }).catch(() => {
      if (alive) setOffers([]);
    });
    return () => {
      alive = false;
    };
  }, [token, account?.token, creds?.workerId]);

  useEffect(() => {
    if (!info || !token) return;
    let alive = true;
    const userToken = account?.token ?? "";
    void (async () => {
      if (!userToken) {
        if (alive) setGate("ready");
        return;
      }
      try {
        await api.me(userToken);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearAccount();
          if (alive) {
            setAccount(null);
            setGate("ready");
          }
          return;
        }
      }
      if (!alive) return;
      try {
        const membership = await api.membership(token, userToken);
        if (!alive) return;
        const saved = loadWorker(info.session_id);
        const action = restoreAction({
          membership: membership.membership,
          workerId: membership.worker_id,
          storedWorkerId: saved?.workerId ?? null,
        });
        if (action === "removed") {
          clearWorker(info.session_id);
          setCreds(null);
          setGate("removed");
          return;
        }
        if (action === "join") {
          clearWorker(info.session_id);
          setCreds(null);
          setGate("ready");
          return;
        }
        if (action === "dashboard" && saved) {
          setBenchmarkMs(saved.benchmarkMs);
          setCompleted(membership.completed_tasks);
          setWorkerStatus(membership.paused ? "paused" : "online");
          setParticipation(membership.paused ? "paused" : "active");
          setCreds(saved);
          setGate("ready");
          return;
        }
        if (credsRef.current?.workerId === membership.worker_id && credsRef.current.workerToken) {
          setGate("ready");
          return;
        }
        const joined = await api.reconnect(info.session_id, token, userToken);
        if (!alive) return;
        const next = workerCreds(info.session_id, joined, readDevice(), membership);
        saveWorker(next);
        setBenchmarkMs(membership.benchmark_ms);
        setCompleted(membership.completed_tasks);
        setWorkerStatus(membership.paused ? "paused" : "online");
        setParticipation(membership.paused ? "paused" : "active");
        setCreds(next);
        setGate("ready");
      } catch (caught) {
        if (!alive) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearAccount();
          setAccount(null);
        }
        setGate("ready");
        setError(caught instanceof Error ? caught.message : "Could not restore this session.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [info, account?.token, token]);

  useEffect(() => {
    if (!account || !creds) return;
    const active = creds;
    let alive = true;
    const state = {
      paused: false,
      benchmarking: false,
      inflight: 0,
      maxInflight: 1,
      sessionStatus: "created" as SessionStatus,
      cancels: [] as Array<() => void>,
      held: [] as ClaimedTask[],
    };

    const push = (line: string) => {
      if (!alive) return;
      const stamped = `${new Date().toLocaleTimeString()} · ${line}`;
      setActivity((prev) => [stamped, ...prev].slice(0, 24));
    };

    const forgetWorker = () => {
      clearWorker(active.sessionId);
      clearTask(active.workerId);
      void clearCheckpoint(active.workerId);
      if (!alive) return;
      setCreds(null);
    };

    const recoverAuth = async () => {
      if (rotations.current >= 1) return false;
      rotations.current += 1;
      const user = accountRef.current;
      const invite = tokenRef.current;
      if (!user || !invite) return false;
      try {
        const membership = await api.membership(invite, user.token);
        if (membership.membership !== "active" || membership.worker_id !== active.workerId) return false;
        const joined = await api.reconnect(active.sessionId, invite, user.token);
        const next: WorkerCreds = {
          ...active,
          workerToken: joined.worker_token,
          displayName: joined.display_name,
          heartbeatIntervalS: joined.heartbeat_interval_s,
        };
        saveWorker(next);
        if (alive) setCreds(next);
        return true;
      } catch {
        return false;
      }
    };

    const rejectWorker = async (caught: unknown) => {
      if (!(caught instanceof ApiError)) return false;
      const left = caught.status === 409 && /left the session/i.test(caught.message);
      if (caught.status !== 401 && !left) return false;
      if (caught.status === 401 && (await recoverAuth())) return true;
      forgetWorker();
      if (alive) setError(caught.message);
      return true;
    };

    const refreshSyncUi = async () => {
      const stats = await getSyncStats(active.workerId);
      if (alive) setSyncStats(stats);
    };

    const synchronise = async () => {
      if (!alive) return 0;
      setSyncing(true);
      setSyncFailed(false);
      try {
        const outcome = await drainResults({ workerId: active.workerId });
        await syncCheckpoint(active.workerId, active.workerToken);
        await refreshSyncUi();
        if (alive && outcome.failed > 0 && outcome.remaining > 0) setSyncFailed(true);
        return outcome.sent;
      } catch {
        if (alive) setSyncFailed(true);
        return 0;
      } finally {
        if (alive) setSyncing(false);
      }
    };

    const beat = async () => {
      const pulse = await api.heartbeat(active.workerId, active.workerToken);
      if (!alive) return pulse.heartbeat_interval_s;
      state.sessionStatus = pulse.session_status;
      state.paused = pulse.status === "paused";
      state.maxInflight = Math.max(1, pulse.max_inflight || 1);
      setCompleted(pulse.completed_tasks || 0);
      setSessionStatus(pulse.session_status);
      setWorkerStatus(pulse.status);
      setParticipation(pulse.status === "paused" ? "paused" : "active");
      setHeartbeatAt(new Date().toLocaleTimeString());
      setHeartbeatReady(true);
      setHeartbeatFailed(false);
      return pulse.heartbeat_interval_s;
    };

    const execute = async (task: ClaimedTask) => {
      const human = task.kind === "record_review" || task.work_mode === "human";
      if (
        !human &&
        task.kind !== "hash_chain" &&
        task.kind !== "mandelbrot" &&
        task.kind !== "sum_squares" &&
        task.kind !== "monte_carlo_pi" &&
        task.kind !== "render_3d" &&
        task.kind !== "image_processing" &&
        task.kind !== "video_processing"
      ) {
        await api.release(task, active.workerId, active.workerToken);
        state.paused = true;
        setParticipation("paused");
        await api.pause(active.workerId, active.workerToken);
        throw new Error("Stopped. This page only runs built-in automatic workloads and record review.");
      }
      const locked = await tryAcquireWorkLock(active.workerId, tabIdRef.current);
      if (!locked) {
        push("Another tab is already running this worker's task. This tab will not execute in parallel.");
        return;
      }
      refreshWorkLock(active.workerId, tabIdRef.current);
      push("Initializing worker.");
      push(`Checking task configuration for ${task.kind}.`);
      push("Loading input data and assigned range.");
      push(`Starting assigned chunk ${task.start.toLocaleString()}–${task.end.toLocaleString()}.`);
      state.held.push(task);
      await saveCheckpoint(active.workerId, task);
      await saveActiveWork({
        workerId: active.workerId,
        task,
        jobName: task.kind,
        savedAt: new Date().toISOString(),
        completedUnits: Math.max(0, (task.checkpoint_step ?? task.start) - task.start),
        nextUnit: task.checkpoint_step ?? task.start,
        localChunks: 0,
        lastCheckpointAt: task.checkpoint_step != null ? new Date().toISOString() : null,
      });
      if (alive) {
        setCurrent(task);
        setStartedAt(Date.now());
        setResultPreview(null);
        setLastCheckpointAt(task.checkpoint_step != null ? new Date().toISOString() : null);
        setFraction(task.checkpoint_step ? Math.min(1, (task.checkpoint_step - task.start) / Math.max(1, task.end - task.start)) : 0);
        setRecovery(null);
      }
      if (human) {
        push(`Opened human-assisted task ${shortId(task.task_id)}. Edit and submit in the workspace.`);
        await new Promise<void>((resolve) => {
          humanDone.current = () => {
            humanDone.current = null;
            resolve();
          };
        });
        state.held = state.held.filter((item) => item.task_id !== task.task_id);
        clearTask(active.workerId);
        await clearCheckpoint(active.workerId);
        if (alive) setCurrent(null);
        return;
      }
      let finished = false;
      try {
        if (onlineRef.current) {
          await api.progress(task, active.workerId, active.workerToken, 0);
        }
        let lastProgress = 0;
        let cancelTask: () => void = () => undefined;
        const onProgress = (nextFraction: number) => {
          if (!alive) return;
          // Avoid re-renders when the adapter reports the same fraction (stops progress-bar flicker).
          setFraction((prev) => (Math.abs(prev - nextFraction) < 0.0005 ? prev : nextFraction));
          if (!onlineRef.current) return;
          const mark = Date.now();
          if (mark - lastProgress < 3000) return;
          lastProgress = mark;
          void api.progress(task, active.workerId, active.workerToken, nextFraction).catch((caught: unknown) => {
            if (caught instanceof ApiError && caught.status === 409) {
              finished = true;
              cancelTask();
            }
          });
        };
        const onCheckpoint = (step: number, sum: number) => {
          const next = { ...task, checkpoint_step: step, checkpoint_sum: sum };
          task.checkpoint_step = step;
          task.checkpoint_sum = sum;
          push(`Saving checkpoint at unit ${step.toLocaleString()}.`);
          void saveCheckpoint(active.workerId, next).then(() => recordLocalChunk(active.workerId));
          if (alive) {
            // Preserve object identity when checkpoint fields are unchanged.
            setCurrent((prev) => {
              if (
                prev &&
                prev.task_id === task.task_id &&
                prev.checkpoint_step === step &&
                prev.checkpoint_sum === sum
              ) {
                return prev;
              }
              return next;
            });
            setLastCheckpointAt(new Date().toISOString());
          }
          if (!onlineRef.current) {
            if (alive) setHeartbeatFailed(true);
            return;
          }
          void api.checkpoint(task, active.workerId, active.workerToken, step, sum).catch((caught: unknown) => {
            if (caught instanceof ApiError && caught.status === 0 && alive) setHeartbeatFailed(true);
          });
        };
        const resume = resumeFrom(task);
        const handle =
          task.kind === "mandelbrot"
              ? runMandelbrot(task, onProgress)
              : task.kind === "render_3d"
              ? runRender3d(task, onProgress)
              : task.kind === "image_processing"
              ? runImageProcessing(task, active.workerId, active.workerToken, onProgress)
              : task.kind === "video_processing"
              ? runVideoProcessing(task, active.workerId, active.workerToken, onProgress)
              : task.kind === "sum_squares"
              ? runSumSquares(task, onProgress, onCheckpoint, loadWorkerPrefs().gpu)
              : task.kind === "monte_carlo_pi"
              ? runMonteCarloPi(
                  {
                    start: task.start,
                    end: task.end,
                    seed: task.seed,
                    checkpoint_step: resume?.step,
                    checkpoint_sum: resume?.sum,
                  },
                  onProgress,
                  onCheckpoint,
                )
              : runHashChain(
                  {
                    start: task.start,
                    end: task.end,
                    seed: task.seed,
                    checkpoint_step: resume?.step,
                    checkpoint_sum: resume?.sum,
                  },
                  onProgress,
                  onCheckpoint,
                );
        cancelTask = handle.cancel;
        state.cancels.push(handle.cancel);
        await requestWakeLock();
        const result = await handle.promise;
        await releaseWakeLock();
        push("Chunk completed. Preparing result.");
        push("Uploading result. Waiting for server acknowledgement.");
        let ack: { valid: boolean; reason: string };
        try {
          ack = await api.result(task, active.workerId, active.workerToken, result.value, result.elapsed_ms, result.pixels);
        } catch (caught) {
          if (!(caught instanceof ApiError) || caught.status === 0) {
            await queueResult({
              id: task.attempt_id,
              task,
              workerId: active.workerId,
              token: active.workerToken,
              value: result.value,
              elapsedMs: result.elapsed_ms,
              pixels: result.pixels,
            });
            await refreshSyncUi();
            if (alive) {
              setResultPreview({
                taskId: task.task_id,
                value: result.value,
                elapsedMs: result.elapsed_ms,
                pixels: result.pixels,
                ackStatus: "queued_offline",
              });
              setFraction(1);
            }
            push("Saved a finished result on this device. It will be sent when the connection returns.");
            finished = true;
            return;
          }
          if (caught.status === 409 || caught.status === 401) {
            finished = true;
            return;
          }
          throw caught;
        }
        finished = true;
        if (!alive) return;
        setResultPreview({
          taskId: task.task_id,
          value: result.value,
          elapsedMs: result.elapsed_ms,
          pixels: result.pixels,
          ackStatus: ack.valid ? "accepted" : "rejected",
          ackReason: ack.reason,
        });
        setFraction(1);
        const engine = "engine" in result && result.engine === "webgpu" ? " WebGPU matched the CPU sum." : "";
        push(
          ack.valid
            ? `Submission successful. Java validated ${shortId(task.task_id)} in ${formatMs(result.elapsed_ms)}; awaiting owner verification.${engine}`
            : `Result rejected: ${ack.reason}`,
        );
        void api.workHistory(active.workerId, active.workerToken).then((rows) => {
          if (alive) setHistory(rows);
        }).catch(() => undefined);
      } catch (caught) {
        if (caught instanceof ApiError && (caught.status === 409 || caught.status === 401)) finished = true;
        throw caught;
      } finally {
        state.held = state.held.filter((item) => item.task_id !== task.task_id);
        if (finished && state.held.length === 0) {
          clearTask(active.workerId);
          await clearCheckpoint(active.workerId);
          await clearActiveWork(active.workerId);
          releaseWorkLock(active.workerId, tabIdRef.current);
          // Keep current briefly so Live Workspace can show the acknowledgement, then clear.
          window.setTimeout(() => {
            if (alive) {
              setCurrent(null);
              setStartedAt(null);
            }
          }, 2500);
        }
      }
    };

    const fail = (caught: unknown) => {
      if (!alive || caught instanceof Cancelled) return;
      if (caught instanceof ApiError && caught.status === 409) {
        push("The coordinator moved this task on.");
        return;
      }
      setError(caught instanceof Error ? caught.message : "The worker loop stopped.");
    };

    let pumpBusy = false;
    const pump = async () => {
      const prefsNow = loadWorkerPrefs();
      if (
        !alive ||
        pumpBusy ||
        holdRecoveryRef.current ||
        !canClaimWork({
          online: onlineRef.current,
          paused: state.paused,
          hidden: document.hidden,
          allowBackground: prefsNow.background,
          sessionActive: state.sessionStatus === "active",
          benchmarking: state.benchmarking,
          atCapacity: state.inflight >= state.maxInflight,
          authorized: contributingRef.current,
        })
      ) {
        return;
      }
      pumpBusy = true;
      state.inflight += 1;
      try {
        const claimed = await api.claim(active.sessionId, active.workerId, active.workerToken);
        if (!alive || !claimed.task) {
          state.inflight -= 1;
          return;
        }
        const claimedTask = claimed.task;
        const resumed = resumeFrom(claimedTask);
        push(
          claimedTask.kind === "mandelbrot" || claimedTask.kind === "render_3d" || claimedTask.kind === "image_processing"
            ? `Claimed tile ${claimedTask.tile ?? claimedTask.start}. A dropped connection restarts this tile.`
            : claimedTask.kind === "video_processing"
              ? `Claimed video frames ${claimedTask.start.toLocaleString()}–${claimedTask.end.toLocaleString()}.`
              : `Claimed ${claimedTask.start.toLocaleString()}–${claimedTask.end.toLocaleString()}${resumed ? " from a checkpoint" : ""}.`,
        );
        void execute(claimedTask)
          .catch(fail)
          .finally(() => {
            state.inflight -= 1;
          });
      } catch (caught) {
        state.inflight -= 1;
        if (await rejectWorker(caught)) return;
        fail(caught);
      } finally {
        pumpBusy = false;
      }
    };

    const boot = async () => {
      void synchronise().then((sent) => {
        if (alive && sent > 0) push(`Sent ${sent} result${sent === 1 ? "" : "s"} saved while offline.`);
      });
      try {
        if (account?.token) {
          const rows = await api.sessionOffers(active.sessionId, account.token);
          if (!alive) return;
          setOffers(rows);
          contributingRef.current = rows.some((row) => row.contributing && row.eligible);
        }
        const past = await api.workHistory(active.workerId, active.workerToken);
        if (alive) setHistory(past);
        await beat();
        if (!alive) return;
        if (!active.benchmarkDone) {
          state.benchmarking = true;
          push(`Running benchmark, ${active.benchmarkIters.toLocaleString()} steps.`);
          try {
            const sample = await runHashChain({ start: 0, end: active.benchmarkIters, seed: 1 }, () => undefined);
            state.cancels.push(sample.cancel);
            const result = await sample.promise;
            const probed = await assessDevice();
            if (alive) setDevice(probed);
            const rttStarted = performance.now();
            await api.capabilities(active.workerId, active.workerToken, {
              benchmark_ms: result.elapsed_ms,
              gpu_available: probed.gpu_available && loadWorkerPrefs().gpu,
              gpu_adapter: probed.gpu_adapter,
              js_heap_mb: probed.js_heap_mb,
              coordinator_rtt_ms: performance.now() - rttStarted,
              profile_version: 1,
              hardware_concurrency: probed.hardware_concurrency,
              device_memory_gb: probed.device_memory_gb,
            });
            const saved = { ...active, benchmarkDone: true, benchmarkMs: result.elapsed_ms };
            saveWorker(saved);
            if (alive) {
              setBenchmarkMs(result.elapsed_ms);
              setCreds(saved);
            }
            push(`Benchmark finished in ${formatMs(result.elapsed_ms)}.`);
          } finally {
            state.benchmarking = false;
            state.cancels = [];
          }
        }
        if (!alive) return;
        let savedTask = await loadCheckpoint(active.workerId);
        if (!savedTask) {
          const legacy = loadTask(active.workerId);
          if (legacy) {
            savedTask = legacy;
            await saveCheckpoint(active.workerId, legacy);
            clearTask(active.workerId);
          }
        }
        const snapshot = await getRecoverySnapshot(active.workerId);
        await refreshSyncUi();
        if (snapshot.available) {
          holdRecoveryRef.current = true;
          if (alive) {
            setRecovery(snapshot);
            push(snapshot.message);
          }
        } else if (savedTask && onlineRef.current) {
          state.inflight += 1;
          try {
            await execute(savedTask);
          } finally {
            state.inflight -= 1;
          }
        }
        await pump();
      } catch (caught) {
        if (!alive || caught instanceof Cancelled) return;
        if (await rejectWorker(caught)) return;
        if (alive) {
          setHeartbeatFailed(true);
          setError(caught instanceof Error ? caught.message : "Could not start computing.");
        }
      }
    };

    let timer = 0;
    let delay = Math.max(1000, active.heartbeatIntervalS * 1000);
    const loop = () => {
      timer = window.setTimeout(() => {
        void (async () => {
          try {
            const interval = await beat();
            delay = Math.max(1000, interval * 1000);
            if (state.sessionStatus === "active") void pump();
          } catch (caught) {
            if (await rejectWorker(caught)) return;
            if (alive) {
              setHeartbeatFailed(true);
              setHeartbeatAt("unavailable");
            }
          }
          if (alive) loop();
        })();
      }, delay);
    };

    const onOnline = () => {
      void synchronise().then((sent) => {
        if (alive && sent > 0) push(`Sent ${sent} result${sent === 1 ? "" : "s"} saved while offline.`);
      });
    };
    window.addEventListener("online", onOnline);

    const poll = window.setInterval(() => void pump(), 2000);
    const disconnect = openSocket(
      active.sessionId,
      { role: "worker", worker_id: active.workerId, worker_token: active.workerToken },
      () => {
        if (state.sessionStatus === "active") void pump();
      },
      (next) => {
        if (!alive) return;
        setSocketState(next);
        if (next === "unauthorized") {
          void rejectWorker(new ApiError(401, "The worker token was rejected."));
        }
      },
    );

    ctrl.current = {
      pause: async () => {
        state.paused = true;
        state.cancels.forEach((cancel) => cancel());
        state.cancels = [];
        await api.pause(active.workerId, active.workerToken);
        // Keep IndexedDB checkpoints so Resume can continue math workloads.
        clearTask(active.workerId);
        releaseWorkLock(active.workerId, tabIdRef.current);
        const snapshot = await getRecoverySnapshot(active.workerId);
        if (!alive) return;
        setParticipation("paused");
        setWorkerStatus("paused");
        setCurrent(null);
        setStartedAt(null);
        setRecovery(snapshot.available ? snapshot : null);
        holdRecoveryRef.current = snapshot.available;
        push(
          snapshot.available
            ? "Paused computing. Checkpoint kept on this device — use Resume to continue."
            : "Paused computing. No resumable checkpoint for the last task (tile workloads restart).",
        );
      },
      resume: async () => {
        await api.resume(active.workerId, active.workerToken);
        state.paused = false;
        if (!alive) return;
        setParticipation("active");
        setWorkerStatus("online");
        push("Resumed computing.");
        void pump();
      },
      leave: async () => {
        state.paused = true;
        state.cancels.forEach((cancel) => cancel());
        state.cancels = [];
        await api.leave(active.workerId, active.workerToken);
        clearTask(active.workerId);
        await clearCheckpoint(active.workerId);
        await clearActiveWork(active.workerId);
        releaseWorkLock(active.workerId, tabIdRef.current);
        clearWorker(active.sessionId);
        window.location.assign("/account");
      },
      resumeRecovery: async () => {
        holdRecoveryRef.current = false;
        const snapshot = await getRecoverySnapshot(active.workerId);
        if (alive) setRecovery(null);
        const task = snapshot.task ?? (await loadCheckpoint(active.workerId));
        if (task) {
          state.inflight += 1;
          try {
            await execute(task);
          } finally {
            state.inflight -= 1;
          }
        }
        void synchronise();
        void pump();
      },
      synchronizeNow: async () => {
        const sent = await synchronise();
        if (alive && sent > 0) push(`Sent ${sent} result${sent === 1 ? "" : "s"} saved while offline.`);
        const snapshot = await getRecoverySnapshot(active.workerId);
        if (alive) {
          setRecovery(snapshot.available ? snapshot : null);
          if (!snapshot.available) holdRecoveryRef.current = false;
        }
      },
      discardRecovery: async () => {
        await discardLocalWork(active.workerId);
        holdRecoveryRef.current = false;
        if (alive) {
          setRecovery(null);
          setSyncStats(await getSyncStats(active.workerId));
          push("Discarded local unsynced progress. Server-confirmed results were kept.");
        }
      },
    };

    void boot();
    loop();
    return () => {
      alive = false;
      state.cancels.forEach((cancel) => cancel());
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener("online", onOnline);
      releaseWorkLock(active.workerId, tabIdRef.current);
      disconnect();
      ctrl.current = null;
    };
  }, [account?.token, creds?.workerId, creds?.workerToken]);

  async function changeOffer(action: "accept" | "start" | "stop", jobId: string) {
    if (!account) throw new Error("Sign in before accepting work.");
    setError("");
    try {
      const next =
        action === "accept"
          ? await api.acceptJob(sessionId, jobId, account.token)
          : action === "start"
            ? await api.startJob(sessionId, jobId, account.token)
            : await api.stopJob(sessionId, jobId, account.token);
      setOffers((rows) => {
        const updated = rows.map((row) => (row.job_id === jobId ? next : row));
        contributingRef.current = updated.some((row) => row.contributing && row.eligible);
        return updated;
      });
      if (action === "start") {
        setActivity((rows) => [`Started contributing to job ${shortId(jobId)}. Waiting for a task lease…`, ...rows].slice(0, 12));
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not update this job.";
      setError(message);
      throw caught instanceof Error ? caught : new Error(message);
    }
  }

  async function join() {
    if (!account) {
      setError("Create an account or log in before joining.");
      return;
    }
    if (!agreed) {
      setError("Consent is required before this browser joins.");
      return;
    }
    setJoining(true);
    setError("");
    try {
      const device = readDevice();
      const joined = await api.join(
        sessionId,
        {
          token,
          display_name: name,
          consent: true,
          contribution_limit: contributionLimit,
          ...device,
        },
        account.token,
      );
      const next = workerCreds(sessionId, joined, device, null);
      saveWorker(next);
      setSessionStatus(joined.session_status);
      setCreds(next);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && /already a participant/i.test(caught.message)) {
        try {
          const joined = await api.reconnect(sessionId, token, account.token);
          const next = workerCreds(sessionId, joined, readDevice(), null);
          next.benchmarkDone = true;
          saveWorker(next);
          setSessionStatus(joined.session_status);
          setCreds(next);
          return;
        } catch (again) {
          setError(again instanceof Error ? again.message : "Could not restore this session.");
          return;
        }
      }
      setError(caught instanceof Error ? caught.message : "Could not join.");
    } finally {
      setJoining(false);
    }
  }

  if (account && creds) {
    const connection = connectionState({
      online,
      syncing,
      syncFailed,
      hasTask: current != null || Boolean(recovery?.available),
      workerStatus,
      socket: socketState,
      heartbeatReady,
      heartbeatFailed,
    });
    const status = headline(workState(workerStatus, current != null), connection);
    return (
      <ContributorWorkspace
        contributor={creds.displayName}
        email={account.email}
        userToken={account.token}
        sessionId={sessionId}
        sessionName={info?.name ?? `Session ${shortId(sessionId)}`}
        sessionStatus={sessionStatus}
        status={status}
        connection={connectionLabel(connection)}
        online={online}
        current={current}
        fraction={fraction}
        completed={completed}
        activity={activity}
        prefs={prefs}
        participation={participation}
        error={error}
        heartbeatAt={heartbeatAt}
        benchmarkMs={benchmarkMs}
        device={device}
        creds={creds}
        offers={offers}
        history={history}
        recovery={recovery}
        syncStats={syncStats}
        resultPreview={resultPreview}
        startedAt={startedAt}
        lastCheckpointAt={lastCheckpointAt}
        onOffer={(action, jobId) => changeOffer(action, jobId)}
        onHumanSubmit={async (task, text, notes) => {
          const started = Date.now();
          const ack = await api.humanResult(task, creds.workerId, creds.workerToken, text, Date.now() - started, notes);
          setResultPreview({
            taskId: task.task_id,
            value: 0,
            elapsedMs: Date.now() - started,
            ackStatus: ack.valid ? "accepted" : "rejected",
            ackReason: ack.reason,
          });
          setActivity((rows) => [
            ack.valid
              ? `Submitted human work for ${shortId(task.task_id)}. Awaiting owner review.`
              : `Human submission rejected: ${ack.reason}`,
            ...rows,
          ].slice(0, 12));
          void api.workHistory(creds.workerId, creds.workerToken).then(setHistory).catch(() => undefined);
          humanDone.current?.();
        }}
        onLogout={() => {
          const userToken = account.token;
          void api.logout(userToken).finally(() => {
            clearAccount();
            setAccount(null);
            setCreds(null);
          });
        }}
        onPrefs={(next) => {
          saveWorkerPrefs(next);
          setPrefs(next);
          if (next.gpu !== prefs.gpu) {
            void api
              .capabilities(creds.workerId, creds.workerToken, { gpu_available: next.gpu && "gpu" in navigator })
              .catch(() => undefined);
          }
        }}
        onPause={() => void ctrl.current?.pause()}
        onResume={() => void ctrl.current?.resume()}
        onLeave={() => {
          if (window.confirm("Leave this session? You will stop computing. Opening this invitation again will ask you to join before you can participate.")) {
            void ctrl.current?.leave();
          }
        }}
        onResumeRecovery={() => void ctrl.current?.resumeRecovery()}
        onSynchronize={() => void ctrl.current?.synchronizeNow()}
        onDiscardLocal={() => {
          if (
            window.confirm(
              "Discard locally saved unsynced progress? Server-confirmed results stay. This cannot be undone on this device.",
            )
          ) {
            void ctrl.current?.discardRecovery();
          }
        }}
        onRetry={() => {
          setError("");
          setHeartbeatFailed(false);
          void ctrl.current?.synchronizeNow();
        }}
      />
    );
  }

  return (
    <Shell>
      {loadingInfo || (info && gate === "loading") ? <p className="mt-6 text-sm">Connecting to the coordinator…</p> : null}
      {infoError ? (
        <div role="alert" className="mt-6 space-y-3 rounded-2xl border border-bad/40 bg-bad/10 p-4 text-sm text-bad">
          <p className="font-medium">Could not open this invitation</p>
          <p>{infoError}</p>
          <p className="text-xs text-muted">
            Coordinator expected at {backendOrigin()}. On phones, open the owner’s shared LAN or public HTTPS invitation — not a localhost URL from another machine. TLS must terminate at a reverse proxy; this app does not issue certificates.
          </p>
          <Button
            tone="ghost"
            onClick={() => {
              setInfo(null);
              setInviteRetry((value) => value + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {gate === "removed" ? (
        <p role="alert" className="mt-6 text-sm text-bad">
          You were removed from this session.
        </p>
      ) : null}
      {info && gate === "ready" ? (
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-sm text-muted">Contributor invitation</p>
            <h2 className="mt-1 text-xl font-semibold break-words">{info.name}</h2>
            <p className="mt-1 text-sm text-muted">Session is {info.status}.</p>
          </div>
          <p className="text-sm leading-6 text-muted">
            Step 1: join this session. Step 2: after joining, open Available Work → Accept &amp; Start Work. Joining alone does not claim tasks.
          </p>
          <OfferList offers={offers} mode="read" onOffer={() => undefined} />
          <DeviceHints />
          {account ? (
            <p className="text-sm">Signed in as {account.displayName} · {account.email}</p>
          ) : (
            <AccountForm onReady={setAccount} />
          )}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void join();
            }}
          >
            <Field label="Name shown to the owner" hint="Optional.">
              <input className={`${inputClass} text-base sm:text-sm`} value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Concurrent tasks">
              <select
                className={`${inputClass} text-base sm:text-sm`}
                value={contributionLimit}
                onChange={(event) => setContributionLimit(Number(event.target.value))}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
            </Field>
            <label className="flex items-start gap-2 text-sm leading-6">
              <input className="mt-1" type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              <span>I agree to let this browser work on tasks for this session.</span>
            </label>
            <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!agreed || joining || !account}>
              {joining ? "Joining…" : "Join"}
            </Button>
          </form>
          {error ? (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Shell>
  );
}

function workerCreds(sessionId: string, joined: JoinResult, device: DeviceInfo, membership: Membership | null): WorkerCreds {
  return {
    sessionId,
    workerId: joined.worker_id,
    workerToken: joined.worker_token,
    displayName: joined.display_name,
    heartbeatIntervalS: joined.heartbeat_interval_s,
    benchmarkIters: joined.benchmark_iters,
    benchmarkDone: membership?.benchmark_ms != null,
    benchmarkMs: membership?.benchmark_ms ?? null,
    hardwareConcurrency: device.hardware_concurrency,
    deviceMemoryGb: device.device_memory_gb,
    browser: device.browser,
    deviceType: device.device_type,
  };
}

const EMPTY_JOBS = "No computational work is available in this session yet. The owner has not published a job for contributors.";

function OfferList({
  offers,
  mode,
  onOffer,
}: {
  offers: Offer[];
  mode: "read" | "act";
  onOffer: (action: "accept" | "start" | "stop", jobId: string) => void;
}) {
  if (offers.length === 0) {
    return <p className="text-sm leading-6 text-muted">{EMPTY_JOBS}</p>;
  }
  return (
    <div className="grid gap-3">
      {offers.map((offer) => (
        <section key={offer.job_id} className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
          <p className="text-sm text-muted">
            {offer.project_name} · {offer.category_label} · {offer.work_mode ?? "automatic"}
          </p>
          <h3 className="mt-1 text-lg font-semibold break-words">{offer.job_name}</h3>
          <p className="mt-2 text-sm text-muted line-clamp-3">{offer.explanation}</p>
          <p className="mt-2 text-xs text-muted">
            {offer.eligibility} · {offer.min_cores} cores
            {offer.min_memory_gb == null ? "" : ` · ~${offer.min_memory_gb} GB hint`} · {offer.gpu ? "GPU" : "CPU"}
          </p>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-accent">View details</summary>
            <dl className="mt-2 grid gap-2 text-xs leading-5 text-muted">
              <div><dt className="text-muted">Purpose</dt><dd className="text-text">{offer.purpose}</dd></div>
              <div><dt className="text-muted">Calculates</dt><dd className="text-text">{offer.calculates}</dd></div>
              <div><dt className="text-muted">Input</dt><dd className="text-text">{offer.input_note}</dd></div>
              <div><dt className="text-muted">Output</dt><dd className="text-text">{offer.output_note}</dd></div>
              <div><dt className="text-muted">Privacy</dt><dd className="text-text">{offer.privacy}</dd></div>
              <div><dt className="text-muted">Checkpoints</dt><dd className="text-text">{offer.checkpoint_note}</dd></div>
            </dl>
          </details>
          {mode === "act" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {!offer.accepted ? (
                <Button onClick={() => onOffer("accept", offer.job_id)}>Accept work</Button>
              ) : !offer.contributing ? (
                <Button disabled={!offer.eligible} onClick={() => onOffer("start", offer.job_id)}>
                  Start contributing
                </Button>
              ) : (
                <Button tone="ghost" onClick={() => onOffer("stop", offer.job_id)}>
                  Stop accepting new tasks
                </Button>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted">After Join → Available Work → device check → Accept &amp; Start Work.</p>
          )}
        </section>
      ))}
    </div>
  );
}

function Shell({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <main className={`mx-auto min-h-screen w-full overflow-x-hidden px-4 py-6 sm:px-6 sm:py-8 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      <div className="glass-panel mb-5 rounded-2xl px-4 py-3">
        <BrandMark
          markClassName="h-9 w-9 shrink-0"
          titleClassName="text-xl font-semibold tracking-tight"
          subtitle="Distributed computing invitation"
        />
      </div>
      {wide ? children : <div className="surface-card rounded-2xl p-4 sm:p-5">{children}</div>}
    </main>
  );
}

function DeviceHints() {
  const device = readDevice();
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div>
        <dt className="text-sm text-muted">Logical processors</dt>
        <dd>{device.hardware_concurrency ?? "not reported"}</dd>
      </div>
      {device.device_memory_gb == null ? null : (
        <div>
          <dt className="text-sm text-muted">Memory hint</dt>
          <dd>{device.device_memory_gb} GB</dd>
        </div>
      )}
    </dl>
  );
}
