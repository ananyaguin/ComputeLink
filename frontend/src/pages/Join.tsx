import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "../api";
import { readDevice } from "../device";
import { formatMs, shortId } from "../format";
import { drainResults, queueResult } from "../offline";
import { Cancelled, runHashChain, runMandelbrot, runSumSquares } from "../runTask";
import { openSocket, type SocketState } from "../socket";
import {
  clearTask,
  clearWorker,
  loadAccount,
  loadTask,
  loadWorker,
  loadWorkerPrefs,
  saveTask,
  saveWorker,
  saveWorkerPrefs,
  type Account,
  type WorkerCreds,
} from "../storage";
import type { ClaimedTask, JoinInfo, SessionStatus, WorkerStatus } from "../types";
import { AccountForm } from "./AccountForm";
import { Button, Field, Mark, Pill, inputClass } from "../ui";

type Participation = "active" | "paused";

export function Join({ sessionId: routeSessionId, token }: { sessionId: string; token: string }) {
  const [sessionId, setSessionId] = useState(routeSessionId);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [infoError, setInfoError] = useState("");
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [account, setAccount] = useState<Account | null>(() => loadAccount());
  const [contributionLimit, setContributionLimit] = useState(1);
  const [prefs, setPrefs] = useState(loadWorkerPrefs);
  const [joining, setJoining] = useState(false);
  const [creds, setCreds] = useState<WorkerCreds | null>(() => (routeSessionId ? loadWorker(routeSessionId) : null));
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<string[]>([]);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("created");
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus>("online");
  const [participation, setParticipation] = useState<Participation>("active");
  const [socketState, setSocketState] = useState<SocketState>("connecting");
  const [heartbeatAt, setHeartbeatAt] = useState<string>("");
  const [current, setCurrent] = useState<ClaimedTask | null>(null);
  const [fraction, setFraction] = useState(0);
  const [benchmarkMs, setBenchmarkMs] = useState<number | null>(null);
  const [lastTaskMs, setLastTaskMs] = useState<number | null>(null);
  const [completed, setCompleted] = useState(0);
  const credsRef = useRef(creds);
  credsRef.current = creds;
  const ctrl = useRef<{ pause: () => Promise<void>; resume: () => Promise<void>; leave: () => Promise<void> } | null>(null);

  useEffect(() => {
    document.title = "ComputeLink · Worker";
  }, []);

  useEffect(() => {
    if (creds) {
      setLoadingInfo(false);
      setBenchmarkMs(creds.benchmarkMs);
      return;
    }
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
        const saved = loadWorker(next.session_id);
        if (saved) {
          setCreds(saved);
          setBenchmarkMs(saved.benchmarkMs);
          return;
        }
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
  }, [routeSessionId, token, creds]);

  useEffect(() => {
    const currentCreds = credsRef.current;
    if (!currentCreds) return;
    const active = currentCreds;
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
      setActivity((prev) => [line, ...prev].slice(0, 12));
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
      saveTask(active.workerId, task);
      if (alive) {
        setCurrent(task);
        setFraction(0);
      }
      try {
        await api.progress(task, active.workerId, active.workerToken, 0);
        let lastProgress = 0;
        const onProgress = (nextFraction: number) => {
          if (!alive) return;
          setFraction(nextFraction);
          const mark = Date.now();
          if (mark - lastProgress < 3000) return;
          lastProgress = mark;
          void api.progress(task, active.workerId, active.workerToken, nextFraction).catch((caught: unknown) => {
            if (caught instanceof ApiError && caught.status === 409) handle.cancel();
          });
        };
        const onCheckpoint = (step: number, sum: number) => {
          const next = { ...task, checkpoint_step: step, checkpoint_sum: sum };
          saveTask(active.workerId, next);
          if (navigator.onLine) {
            void api.checkpoint(task, active.workerId, active.workerToken, step, sum).catch(() => undefined);
          }
        };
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
                    checkpoint_step: task.checkpoint_step,
                    checkpoint_sum: task.checkpoint_sum,
                  },
                  onProgress,
                  onCheckpoint,
                );
        state.cancels.push(handle.cancel);
        const result = await handle.promise;
        let ack: { valid: boolean; reason: string };
        try {
          ack = await api.result(
            task,
            active.workerId,
            active.workerToken,
            result.value,
            result.elapsed_ms,
            result.pixels,
          );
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
            push("Saved the result on this browser. It will be sent when the coordinator is reachable.");
            return;
          }
          throw caught;
        }
        if (!alive) return;
        setLastTaskMs(result.elapsed_ms);
        const engine = "engine" in result && result.engine === "webgpu" ? " WebGPU matched the CPU sum." : "";
        push(
          ack.valid
            ? `Finished ${shortId(task.task_id)} in ${formatMs(result.elapsed_ms)}.${engine}`
            : `Result rejected: ${ack.reason}`,
        );
      } finally {
        state.held = state.held.filter((item) => item.task_id !== task.task_id);
        if (state.held.length === 0) {
          clearTask(active.workerId);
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
      if (!alive || state.paused || state.benchmarking || state.sessionStatus !== "active") return;
      if (!navigator.onLine) return;
      if (document.hidden && !loadWorkerPrefs().background) return;
      if (state.inflight >= state.maxInflight) return;
      state.inflight += 1;
      try {
        const claimed = await api.claim(active.sessionId, active.workerId, active.workerToken);
        if (!alive || !claimed.task) {
          state.inflight -= 1;
          return;
        }
        const claimedTask = claimed.task;
        push(
          claimedTask.kind === "mandelbrot"
            ? `Claimed tile ${claimedTask.tile ?? claimedTask.start} (${claimedTask.x0 ?? "?"},${claimedTask.y0 ?? "?"}).`
            : claimedTask.kind === "sum_squares"
              ? `Claimed sum of squares ${claimedTask.start.toLocaleString()}–${claimedTask.end.toLocaleString()}${claimedTask.checkpoint_step ? " from a checkpoint" : ""}.`
              : `Claimed ${claimedTask.start.toLocaleString()}–${claimedTask.end.toLocaleString()}${claimedTask.checkpoint_step ? " from a checkpoint" : ""}.`,
        );
        void execute(claimedTask)
          .catch(fail)
          .finally(() => {
            state.inflight -= 1;
          });
      } catch (caught) {
        state.inflight -= 1;
        fail(caught);
      }
    };

    const boot = async () => {
      void drainResults().then((sent) => {
        if (alive && sent > 0) push(`Sent ${sent} result${sent === 1 ? "" : "s"} saved while offline.`);
      });
      window.addEventListener("online", () => {
        void drainResults().then((sent) => {
          if (alive && sent > 0) push(`Sent ${sent} result${sent === 1 ? "" : "s"} saved while offline.`);
        });
      });
      try {
        await beat();
        if (!alive) return;
        if (!active.benchmarkDone) {
          state.benchmarking = true;
          push(`Running benchmark, ${active.benchmarkIters.toLocaleString()} steps.`);
          try {
            const sample = await runHashChain(
              { start: 0, end: active.benchmarkIters, seed: 1 },
              () => undefined,
            );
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
        const savedTask = loadTask(active.workerId);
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
        if (caught instanceof ApiError && (caught.status === 401 || caught.status === 409)) {
          clearWorker(active.sessionId);
          clearTask(active.workerId);
          if (alive) {
            setCreds(null);
            setError(caught.message);
          }
          return;
        }
        if (alive) setError(caught instanceof Error ? caught.message : "Could not start computing.");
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
            if (caught instanceof ApiError && (caught.status === 401 || caught.status === 409)) {
              clearWorker(active.sessionId);
              if (alive) {
                setCreds(null);
                setError(caught.message);
              }
              return;
            }
            if (alive) setHeartbeatAt("failed");
          }
          if (alive) loop();
        })();
      }, delay);
    };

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
          clearWorker(active.sessionId);
          setCreds(null);
          setError("The worker token was rejected.");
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
        clearWorker(active.sessionId);
        if (!alive) return;
        setCreds(null);
        push("Left the session.");
      },
    };

    void boot();
    loop();
    return () => {
      alive = false;
      state.cancels.forEach((cancel) => cancel());
      for (const held of state.held) {
        clearTask(active.workerId);
        void api.release(held, active.workerId, active.workerToken).catch(() => undefined);
      }
      window.clearTimeout(timer);
      window.clearInterval(poll);
      disconnect();
      ctrl.current = null;
    };
  }, [creds?.workerId]);

  async function join() {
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
        account?.token,
      );
      const next: WorkerCreds = {
        sessionId,
        workerId: joined.worker_id,
        workerToken: joined.worker_token,
        displayName: joined.display_name,
        heartbeatIntervalS: joined.heartbeat_interval_s,
        benchmarkIters: joined.benchmark_iters,
        benchmarkDone: false,
        benchmarkMs: null,
        hardwareConcurrency: device.hardware_concurrency,
        deviceMemoryGb: device.device_memory_gb,
        browser: device.browser,
        deviceType: device.device_type,
      };
      saveWorker(next);
      setSessionStatus(joined.session_status);
      setCreds(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not join.");
    } finally {
      setJoining(false);
    }
  }

  if (!creds) {
    return (
      <Shell>
        <p className="text-xs uppercase tracking-wide text-muted">Worker</p>
        {loadingInfo ? <p className="mt-6 text-sm">Checking the invitation…</p> : null}
        {infoError ? (
          <p role="alert" className="mt-6 text-sm text-bad">
            {infoError}
          </p>
        ) : null}
        {info ? (
          <form
            className="mt-6 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void join();
            }}
          >
            <div>
              <h2 className="text-lg font-semibold">{info.name}</h2>
              {info.description ? <p className="mt-1 text-sm text-muted">{info.description}</p> : null}
              <p className="mt-1 font-mono text-xs text-muted">{shortId(info.session_id)}</p>
              <div className="mt-2">
                <Pill value={info.status} />
              </div>
            </div>
            <p className="text-sm leading-6 text-muted">{info.work_description}</p>
            <DeviceHints />
            <p className="text-sm leading-6 text-muted">{info.consent}</p>
            {account ? (
              <p className="text-sm">Signed in as {account.email}</p>
            ) : (
              <AccountForm onReady={setAccount} />
            )}
            <p className="text-xs text-muted">{info.connected_workers} workers currently in the heartbeat window.</p>
            <Field label="Name shown to the master" hint="Optional. A short name is generated if you leave this blank.">
              <input className={inputClass} value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Concurrent tasks">
              <select
                className={inputClass}
                value={contributionLimit}
                onChange={(event) => setContributionLimit(Number(event.target.value))}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input className="mt-1" type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              <span>I understand and I want this browser to participate.</span>
            </label>
            <Button type="submit" disabled={!agreed || joining || !account}>
              {joining ? "Joining…" : "Join as Worker"}
            </Button>
            {error ? (
              <p role="alert" className="text-sm text-bad">
                {error}
              </p>
            ) : null}
          </form>
        ) : null}
      </Shell>
    );
  }

  const socketCopy =
    socketState === "open" ? "WebSocket open" : socketState === "connecting" ? "WebSocket connecting" : socketState === "closed" ? "WebSocket reconnecting" : "WebSocket rejected";

  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Worker · {creds.displayName}</p>
        <Pill value={workerStatus} />
      </div>
      <h2 className="mt-2 text-lg font-semibold">Session {shortId(sessionId)}</h2>
      <p className="mt-1 text-sm text-muted">
        Session is {sessionStatus}. {socketCopy}. Last heartbeat {heartbeatAt || "pending"}.
      </p>
      {sessionStatus === "created" ? (
        <p className="mt-3 text-sm">The master has not started the session. You can stay joined. Work begins when it is active.</p>
      ) : null}
      {sessionStatus === "paused" ? (
        <p className="mt-3 text-sm">The session is paused. This page will not claim new tasks. Saved results stay saved.</p>
      ) : null}
      {sessionStatus === "completed" ? (
        <p className="mt-3 text-sm">The session is completed. Saved results stay saved.</p>
      ) : null}
      {sessionStatus === "stopped" ? (
        <p className="mt-3 text-sm">The session is stopped. This page will not claim new tasks.</p>
      ) : null}
      {account ? <p className="mt-2 text-sm text-muted">Account {account.email}</p> : null}
      <p className="mt-2 text-sm text-muted">
        {typeof navigator !== "undefined" && navigator.onLine ? "Online. New tasks come from the coordinator." : "Offline. This page will not ask for new tasks. A result already started can be saved here and sent after reconnect. Closing the browser stops the work."}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Stat label="Logical processors" value={creds.hardwareConcurrency == null ? "not reported" : String(creds.hardwareConcurrency)} />
        <Stat label="Device memory hint" value={creds.deviceMemoryGb == null ? "not reported" : `${creds.deviceMemoryGb} GB`} />
        <Stat label="Browser" value={creds.browser} />
        <Stat label="Device type" value={`${creds.deviceType}, inferred from the user agent`} />
        <Stat label="Benchmark" value={benchmarkMs == null ? "running or not stored" : formatMs(benchmarkMs)} />
        <Stat label="Last task" value={formatMs(lastTaskMs)} />
        <Stat label="Completed tasks" value={String(completed)} />
        <Stat label="Contribution" value={`${completed} verified task${completed === 1 ? "" : "s"}`} />
        <Stat label="Consent" value="Given before this browser started computing" />
        <Stat label="Task limit" value={String(contributionLimit)} />
        <Stat label="GPU attempt" value={prefs.gpu ? "Allowed, CPU if it does not match" : "Off"} />
        <Stat label="Background" value={prefs.background ? "May claim while this tab is hidden" : "No new tasks while this tab is hidden"} />
        <Stat label="Connection" value={socketCopy} />
      </dl>
      <p className="mt-2 text-xs text-muted">
        These figures are what the browser reports or what this page measured. They are not CPU utilization or free RAM.
      </p>
      <section className="mt-4 rounded-xl border border-line bg-ink p-3">
        {current ? (
          <>
            <p className="text-sm">
              Task {shortId(current.task_id)} · {fraction > 0 ? "Calculating" : "Assigned"} ·{" "}
              {current.kind === "mandelbrot"
                ? `tile ${current.x0 ?? 0},${current.y0 ?? 0} · ${Math.max(0, (current.x1 ?? 0) - (current.x0 ?? 0))}×${Math.max(0, (current.y1 ?? 0) - (current.y0 ?? 0))}`
                : `steps ${current.start.toLocaleString()}–${current.end.toLocaleString()}`}
            </p>
            <div className="mt-2 h-2 rounded-full bg-panel">
              <div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.round(fraction * 100)}%` }} />
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">{participation === "paused" ? "Computing is paused." : "Waiting for a task."}</p>
        )}
      </section>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-bad">
          {error}
        </p>
      ) : null}
      <div className="mt-4 space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={prefs.gpu}
            onChange={(event) => {
              const next = { ...prefs, gpu: event.target.checked };
              saveWorkerPrefs(next);
              setPrefs(next);
              if (creds) {
                void api.capabilities(creds.workerId, creds.workerToken, {
                  gpu_available: next.gpu && "gpu" in navigator,
                }).catch(() => undefined);
              }
            }}
          />
          Allow a WebGPU attempt on small sum-of-squares tasks
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={prefs.background}
            onChange={(event) => {
              const next = { ...prefs, background: event.target.checked };
              saveWorkerPrefs(next);
              setPrefs(next);
            }}
          />
          Keep claiming tasks while this tab is in the background
        </label>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        {participation === "paused" ? (
          <Button className="flex-1" onClick={() => void ctrl.current?.resume()}>
            Resume computing
          </Button>
        ) : (
          <Button tone="warn" className="flex-1" onClick={() => void ctrl.current?.pause()}>
            Pause computing
          </Button>
        )}
        <Button
          tone="ghost"
          className="flex-1"
          onClick={() => {
            if (window.confirm("Leave this session? This browser will stop computing.")) {
              void ctrl.current?.leave();
            }
          }}
        >
          Leave session
        </Button>
      </div>
      {activity.length > 0 ? (
        <ul className="mt-4 space-y-1 text-sm text-muted">
          {activity.map((line, index) => (
            <li key={`${line}-${index}`}>{line}</li>
          ))}
        </ul>
      ) : null}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto min-h-screen max-w-lg px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <Mark />
        <div>
          <h1 className="text-xl font-semibold">ComputeLink</h1>
          <p className="text-xs text-muted">Intelligent Distributed Computing</p>
        </div>
      </div>
      <div className="rounded-2xl border border-line bg-card/90 p-4 shadow-[0_10px_30px_rgb(0_0_0/0.18)]">{children}</div>
    </main>
  );
}

function DeviceHints() {
  const device = readDevice();
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div>
        <dt className="text-xs text-muted">CPU cores hint</dt>
        <dd>{device.hardware_concurrency ?? "not reported"}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted">Memory hint</dt>
        <dd>{device.device_memory_gb == null ? "not reported" : `${device.device_memory_gb} GB`}</dd>
      </div>
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1">{value}</dd>
    </div>
  );
}
