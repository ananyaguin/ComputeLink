import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "../api";
import {
  CLOSED_PAGE,
  canClaimWork,
  connectionLabel,
  connectionState,
  headline,
  headlineLabel,
  restoreAction,
  resumeFrom,
  workState,
  type Headline,
} from "../contributor";
import { readDevice, type DeviceInfo } from "../device";
import { formatMs, shortId } from "../format";
import { clearCheckpoint, drainResults, loadCheckpoint, queueResult, saveCheckpoint, syncCheckpoint } from "../offline";
import { Cancelled, runHashChain, runMandelbrot, runSumSquares } from "../runTask";
import { openSocket, type SocketState } from "../socket";
import { sessionLabel } from "../status";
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
import { AccountForm } from "./AccountForm";
import { Button, Field, Mark, inputClass } from "../ui";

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
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [current, setCurrent] = useState<ClaimedTask | null>(null);
  const [fraction, setFraction] = useState(0);
  const [benchmarkMs, setBenchmarkMs] = useState<number | null>(null);
  const [completed, setCompleted] = useState(0);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [history, setHistory] = useState<WorkItem[]>([]);
  const contributingRef = useRef(false);
  const credsRef = useRef(creds);
  credsRef.current = creds;
  const accountRef = useRef(account);
  accountRef.current = account;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const ctrl = useRef<{ pause: () => Promise<void>; resume: () => Promise<void>; leave: () => Promise<void> } | null>(null);
  const rotations = useRef(0);

  useEffect(() => {
    document.title = "ComputeLink · Contributor";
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
        setInfoError(caught instanceof Error ? caught.message : "Could not open this invitation.");
      })
      .finally(() => {
        if (alive) setLoadingInfo(false);
      });
    return () => {
      alive = false;
    };
  }, [routeSessionId, token]);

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
      setActivity((prev) => [line, ...prev].slice(0, 8));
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

    const synchronise = async () => {
      if (!alive) return 0;
      setSyncing(true);
      try {
        const sent = await drainResults();
        await syncCheckpoint(active.workerId, active.workerToken);
        return sent;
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
      if (task.kind !== "hash_chain" && task.kind !== "mandelbrot" && task.kind !== "sum_squares") {
        await api.release(task, active.workerId, active.workerToken);
        state.paused = true;
        setParticipation("paused");
        await api.pause(active.workerId, active.workerToken);
        throw new Error("Stopped. This page only runs the built-in hash chain, sum of squares, and Mandelbrot tiles.");
      }
      state.held.push(task);
      await saveCheckpoint(active.workerId, task);
      if (alive) {
        setCurrent(task);
        setFraction(task.checkpoint_step ? Math.min(1, (task.checkpoint_step - task.start) / Math.max(1, task.end - task.start)) : 0);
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
          setFraction(nextFraction);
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
          void saveCheckpoint(active.workerId, next);
          if (!onlineRef.current) return;
          void api.checkpoint(task, active.workerId, active.workerToken, step, sum).catch(() => undefined);
        };
        const resume = resumeFrom(task);
        const handle =
          task.kind === "mandelbrot"
            ? runMandelbrot(task, onProgress)
            : task.kind === "sum_squares"
              ? runSumSquares(task, onProgress, onCheckpoint, loadWorkerPrefs().gpu)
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
        const result = await handle.promise;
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
            });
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
        const engine = "engine" in result && result.engine === "webgpu" ? " WebGPU matched the CPU sum." : "";
        push(
          ack.valid
            ? `Finished ${shortId(task.task_id)} in ${formatMs(result.elapsed_ms)}. Java accepted the result.${engine}`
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
          if (alive) setCurrent(null);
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

    const pump = async () => {
      const prefsNow = loadWorkerPrefs();
      if (
        !alive ||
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
          claimedTask.kind === "mandelbrot"
            ? `Claimed tile ${claimedTask.tile ?? claimedTask.start}. A dropped connection restarts this tile.`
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
            await api.capabilities(active.workerId, active.workerToken, {
              benchmark_ms: result.elapsed_ms,
              gpu_available: "gpu" in navigator && loadWorkerPrefs().gpu,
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
        if (savedTask) {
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
        clearTask(active.workerId);
        await clearCheckpoint(active.workerId);
        if (!alive) return;
        setParticipation("paused");
        setWorkerStatus("paused");
        setCurrent(null);
        push("Paused computing.");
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
        clearWorker(active.sessionId);
        window.location.assign("/account");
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
      disconnect();
      ctrl.current = null;
    };
  }, [account?.token, creds?.workerId, creds?.workerToken]);

  async function changeOffer(action: "accept" | "start" | "stop", jobId: string) {
    if (!account) return;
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
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update this job.");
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
      workerStatus,
      socket: socketState,
      heartbeatReady,
      heartbeatFailed,
    });
    const status = headline(workState(workerStatus, current != null), connection);
    const device = readDevice();
    return (
      <Shell wide>
        <ContributorDashboard
          contributor={creds.displayName}
          email={account.email}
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
          onOffer={(action, jobId) => void changeOffer(action, jobId)}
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
        />
      </Shell>
    );
  }

  return (
    <Shell>
      {loadingInfo || (info && gate === "loading") ? <p className="mt-6 text-sm">Checking the invitation…</p> : null}
      {infoError ? (
        <p role="alert" className="mt-6 text-sm text-bad">
          {infoError}
        </p>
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
            Join this session to see the jobs and choose one. Joining does not start computation.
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

function ContributorDashboard({
  contributor,
  email,
  sessionName,
  sessionStatus,
  status,
  connection,
  online,
  current,
  fraction,
  completed,
  activity,
  prefs,
  participation,
  error,
  heartbeatAt,
  benchmarkMs,
  device,
  creds,
  offers,
  history,
  onOffer,
  onLogout,
  onPrefs,
  onPause,
  onResume,
  onLeave,
}: {
  contributor: string;
  email: string;
  sessionName: string;
  sessionStatus: SessionStatus;
  status: Headline;
  connection: string;
  online: boolean;
  current: ClaimedTask | null;
  fraction: number;
  completed: number;
  activity: string[];
  prefs: { gpu: boolean; background: boolean };
  participation: Participation;
  error: string;
  heartbeatAt: string;
  benchmarkMs: number | null;
  device: DeviceInfo;
  creds: WorkerCreds;
  offers: Offer[];
  history: WorkItem[];
  onOffer: (action: "accept" | "start" | "stop", jobId: string) => void;
  onLogout: () => void;
  onPrefs: (next: { gpu: boolean; background: boolean }) => void;
  onPause: () => void;
  onResume: () => void;
  onLeave: () => void;
}) {
  const percent = Math.max(0, Math.min(100, Math.round(fraction * 100)));
  return (
    <div data-testid="contributor-dashboard" className="grid min-w-0 gap-4">
      <section className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <p className="text-sm text-muted">Contributor</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight break-words">{contributor}</h2>
        <p className="mt-1 text-lg break-words">{sessionName}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span data-testid="contributor-status" className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-medium ${statusTone(status)}`}>
            {headlineLabel(status)}
          </span>
          <span className="text-sm text-muted">Connection · {connection}</span>
          <span className="text-sm text-muted">Session · {sessionLabel(sessionStatus)}</span>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted">{sessionNote(sessionStatus)}</p>
        <p className="mt-2 text-sm text-muted">
          {email}
          <button type="button" className="ml-3 underline" onClick={onLogout}>
            Log out
          </button>
        </p>
      </section>

      <OfferList offers={offers} mode="act" onOffer={onOffer} />

      <section className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <h3 className="text-sm font-semibold">My current work</h3>
        {current ? (
          <CurrentWork current={current} fraction={fraction} percent={percent} offer={offers.find((row) => row.job_id === current.job_id) ?? null} />
        ) : (
          <p className="mt-2 text-base text-muted">
            {participation === "paused" ? "Computing is paused. No new tasks will be claimed." : "Waiting for work."}
          </p>
        )}
        <p className="mt-3 text-sm leading-6 text-muted">
          {online
            ? "New tasks are claimed only after you accept a job and press Start contributing."
            : "Offline. New tasks stay with the coordinator. Work already assigned can keep a local checkpoint."}{" "}
          {CLOSED_PAGE}
        </p>
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <h3 className="text-sm font-semibold">Work history</h3>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No assigned tasks yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {history.map((item) => (
              <li key={`${item.task_id}-${item.attempt_number}`} className="min-w-0 text-sm leading-6">
                <span className="font-medium">{workLabel(item.status, item.attempt_number)}</span>
                <span className="text-muted"> · {item.job_name} · {item.kind === "mandelbrot" ? `tile ${item.start}` : `${item.start.toLocaleString()}–${item.end.toLocaleString()}`}</span>
                <span className="block text-muted">Attempt {item.attempt_number}{item.result_valid == null ? "" : item.result_valid ? " · Java verified" : " · Java rejected"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Metric label="Completed tasks" value={String(completed)} />
        <Metric label="Verified contributions" value={String(completed)} />
        <Metric label="Connection" value={connection} />
      </div>

      <section className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <h3 className="text-sm font-semibold">Device contribution</h3>
        <div className="mt-3 space-y-3 text-sm leading-6">
          <label className="flex items-start gap-2">
            <input
              className="mt-1"
              type="checkbox"
              checked={prefs.gpu}
              onChange={(event) => onPrefs({ ...prefs, gpu: event.target.checked })}
            />
            <span>Allow a WebGPU attempt on small sum-of-squares tasks</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              className="mt-1"
              type="checkbox"
              checked={prefs.background}
              onChange={(event) => onPrefs({ ...prefs, background: event.target.checked })}
            />
            <span>Keep claiming tasks for jobs you already started, even when this tab is in the background. This does not accept a job.</span>
          </label>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {participation === "paused" ? (
            <Button className="min-h-11 flex-1" onClick={onResume}>
              Resume computing
            </Button>
          ) : (
            <Button tone="warn" className="min-h-11 flex-1" onClick={onPause}>
              Pause computing
            </Button>
          )}
          <Button tone="ghost" className="min-h-11 flex-1" onClick={onLeave}>
            Leave session
          </Button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-bad">
            {error}
          </p>
        ) : null}
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <h3 className="text-sm font-semibold">Recent activity</h3>
        {activity.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No activity yet.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm leading-6 text-muted">
            {activity.map((line, index) => (
              <li key={`${line}-${index}`} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="min-w-0 rounded-2xl border border-line bg-card/90 p-4 sm:p-5">
        <summary className="cursor-pointer text-base font-semibold">Advanced Device Diagnostics</summary>
        <p className="mt-3 text-sm leading-6 text-muted">
          Logical processors are a browser report, not CPU utilisation. A memory figure is a browser hint, not free RAM.
        </p>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <Diag label="Logical processors" value={device.hardware_concurrency == null ? "Not reported" : String(device.hardware_concurrency)} />
          <Diag label="Browser" value={device.browser || creds.browser || "Not reported"} />
          <Diag label="Device type estimate" value={device.device_type} />
          <Diag label="WebGPU" value={"gpu" in navigator ? "Available in this browser" : "Not available"} />
          <Diag label="Benchmark" value={benchmarkMs == null ? "Not stored" : formatMs(benchmarkMs)} />
          <Diag label="Last heartbeat" value={heartbeatAt || "Waiting"} />
          <Diag label="Connection" value={connection} />
          <Diag label="GPU attempt" value={prefs.gpu ? "Allowed. CPU is used if it does not match." : "Off"} />
          {device.device_memory_gb == null ? null : <Diag label="Device memory hint" value={`${device.device_memory_gb} GB`} />}
        </dl>
      </details>
    </div>
  );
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
          <p className="text-sm text-muted">{offer.project_name} · {offer.category_label}</p>
          <h3 className="mt-1 text-lg font-semibold break-words">{offer.job_name}</h3>
          <p className="mt-2 text-sm leading-6">{offer.explanation}</p>
          <dl className="mt-3 grid gap-2 text-sm leading-6">
            <div><dt className="text-muted">Why this runs</dt><dd>{offer.purpose}</dd></div>
            <div><dt className="text-muted">What this browser calculates</dt><dd>{offer.calculates}</dd></div>
            <div><dt className="text-muted">What arrives on this device</dt><dd>{offer.input_note}</dd></div>
            <div><dt className="text-muted">What it sends back</dt><dd>{offer.output_note}</dd></div>
            <div><dt className="text-muted">Privacy</dt><dd>{offer.privacy}</dd></div>
            <div>
              <dt className="text-muted">Resources requested</dt>
              <dd>
                {offer.min_cores} logical processors reported by the browser
                {offer.min_memory_gb == null ? "" : `, about ${offer.min_memory_gb} GB device memory`}
                {offer.gpu ? ", GPU" : ", CPU"}. {offer.requirements_note}
              </dd>
            </div>
            <div><dt className="text-muted">This device</dt><dd>{offer.eligibility}</dd></div>
            <div><dt className="text-muted">Checkpoints</dt><dd>{offer.checkpoint_note}</dd></div>
            <div>
              <dt className="text-muted">Your task limit</dt>
              <dd>{offer.contribution_limit > 0 ? `${offer.contribution_limit} at a time` : "The session default"}</dd>
            </div>
          </dl>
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
            <p className="mt-3 text-sm text-muted">Join this session, then accept the job and press Start contributing.</p>
          )}
        </section>
      ))}
    </div>
  );
}

function CurrentWork({
  current,
  fraction,
  percent,
  offer,
}: {
  current: ClaimedTask;
  fraction: number;
  percent: number;
  offer: Offer | null;
}) {
  const span = Math.max(1, current.end - current.start);
  const done = Math.min(span, Math.max(0, Math.round(fraction * span)));
  const measurable = current.kind === "hash_chain" || current.kind === "sum_squares";
  return (
    <dl className="mt-3 grid gap-2 text-sm leading-6">
      <div><dt className="text-muted">Project and job</dt><dd className="break-words">{offer ? `${offer.project_name} · ${offer.job_name}` : current.job_id}</dd></div>
      <div><dt className="text-muted">Category</dt><dd>{offer?.category_label ?? current.kind}</dd></div>
      <div><dt className="text-muted">Task</dt><dd className="break-all">{current.task_id}</dd></div>
      <div><dt className="text-muted">Job</dt><dd className="break-all">{current.job_id}</dd></div>
      <div><dt className="text-muted">Assigned portion</dt><dd>{taskTitle(current)}</dd></div>
      <div><dt className="text-muted">Attempt</dt><dd>{current.attempt_number}</dd></div>
      <div><dt className="text-muted">Lease until</dt><dd>{current.lease_expires_at}</dd></div>
      {measurable ? (
        <div>
          <dt className="text-muted">Progress from the running task</dt>
          <dd>
            {done.toLocaleString()} of {span.toLocaleString()} units · {percent}% · {(span - done).toLocaleString()} remaining
          </dd>
        </div>
      ) : (
        <div>
          <dt className="text-muted">Execution state</dt>
          <dd>{fraction > 0 ? `Tile renderer reported ${percent}%.` : "Tile assigned. The renderer has not reported progress yet. An interrupted tile restarts."}</dd>
        </div>
      )}
      {measurable && fraction > 0 ? (
        <div className="h-2 overflow-hidden rounded-full bg-ink" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <div><dt className="text-muted">Checkpoint</dt><dd>{checkpointNote(current)}</dd></div>
    </dl>
  );
}

function workLabel(status: string, attempt: number): string {
  switch (status) {
    case "assigned":
      return attempt > 1 ? "Reassigned" : "Assigned";
    case "running":
      return "Running";
    case "completed":
      return "Verified";
    case "rejected":
      return "Failed";
    case "expired":
      return "Reassigned";
    default:
      return status;
  }
}

function sessionNote(status: SessionStatus): string {
  switch (status) {
    case "created":
      return "The owner has not started this session. You stay joined.";
    case "active":
      return "This session is active.";
    case "paused":
      return "The session is paused. This page will not claim new tasks.";
    case "completed":
      return "This session is completed.";
    case "stopped":
      return "This session is stopped. This page will not claim new tasks.";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

function taskTitle(task: ClaimedTask): string {
  if (task.kind === "mandelbrot") {
    return `Mandelbrot tile ${task.x0 ?? 0}, ${task.y0 ?? 0}`;
  }
  if (task.kind === "sum_squares") {
    return `Sum of squares ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  }
  if (task.kind === "hash_chain") {
    return `Hash chain ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  }
  return task.kind;
}

function checkpointNote(task: ClaimedTask): string {
  if (task.kind === "mandelbrot") return "This tile restarts if the connection drops. It does not resume mid-tile.";
  if (task.checkpoint_step == null) return "No checkpoint on this task yet.";
  return `Checkpoint saved at step ${task.checkpoint_step.toLocaleString()}.`;
}

function statusTone(status: Headline): string {
  switch (status) {
    case "online":
    case "waiting":
      return "bg-ok/15 text-ok";
    case "executing":
      return "bg-cyan/15 text-cyan";
    case "connecting":
    case "syncing":
    case "paused":
      return "bg-warn/15 text-warn";
    case "disconnected":
      return "bg-bad/15 text-bad";
    case "left":
      return "bg-white/10 text-muted";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-card/90 px-3 py-3 sm:px-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 truncate text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Diag({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 break-words">{value}</dd>
    </div>
  );
}

function Shell({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <main className={`mx-auto min-h-screen w-full overflow-x-hidden px-4 py-6 sm:px-6 sm:py-8 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      <div className="mb-5 flex items-center gap-3">
        <Mark />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">ComputeLink</h1>
          <p className="text-sm text-muted">Intelligent Distributed Computing</p>
        </div>
      </div>
      {wide ? children : <div className="rounded-2xl border border-line bg-card/90 p-4 shadow-[0_10px_30px_rgb(0_0_0/0.18)] sm:p-5">{children}</div>}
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
