import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardData, Task, Worker } from "../types";
import {
  demonstrationTrainRows,
  javaAppliedLabel,
  predictionSource,
  Scheduler,
  workerReliability,
} from "./Scheduler";
import type { PanelProps } from "./props";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    api: {
      ...actual.api,
      scheduleDecisions: vi.fn(async () => []),
      scheduleMode: vi.fn(async () => ({ mode: "eager", source: "config", note: "" })),
      setScheduleMode: vi.fn(async (_sessionId: string, _token: string, mode: string) => ({
        mode,
        source: "api",
        note: "",
      })),
      listBenchmarkTrials: vi.fn(async () => []),
      trainSchedule: vi.fn(async () => ({ note: "Need at least 24 measured rows." })),
    },
  };
});

vi.mock("../origin", () => ({
  aiOrigin: () => "http://ai.test",
}));

const { api } = await import("../api");

function worker(overrides: Partial<Worker> = {}): Worker {
  return {
    id: "worker-a",
    session_id: "s1",
    display_name: "Worker A",
    status: "online",
    device_type: "desktop",
    browser: "Chrome",
    user_agent: "test",
    hardware_concurrency: 8,
    device_memory_gb: 8,
    gpu_available: false,
    benchmark_ms: 6,
    last_task_ms: 11,
    last_seen_at: "2026-05-01T00:00:00Z",
    joined_at: "2026-05-01T00:00:00Z",
    left_at: null,
    socket_connected: true,
    missed_heartbeats: 0,
    paused: false,
    ...overrides,
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    job_id: "j1",
    status: "COMPLETED",
    assigned_worker_id: "worker-a",
    attempt_number: 1,
    lease_expires_at: null,
    start_unit: 0,
    end_unit: 10,
    created_at: "2026-05-01T00:00:00Z",
    started_at: "2026-05-01T00:00:00Z",
    completed_at: "2026-05-01T00:00:01Z",
    result_id: null,
    attempts: [
      {
        id: "a1",
        worker_id: "worker-a",
        attempt_number: 1,
        status: "completed",
        started_at: "2026-05-01T00:00:00Z",
        finished_at: "2026-05-01T00:00:01Z",
        result_valid: true,
        result_value: 1,
        elapsed_ms: 11,
        reason: null,
      },
    ],
    checkpoint_step: null,
    checkpoint_sum: null,
    ...overrides,
  };
}

function dashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    session: {
      id: "s1",
      name: "Demo",
      description: "",
      status: "active",
      created_at: "2026-05-01T00:00:00Z",
      started_at: "2026-05-01T00:00:00Z",
      stopped_at: null,
      join_token_expires_at: "2026-05-02T00:00:00Z",
      connected_workers: 1,
      available_workers: 1,
      paused_workers: 0,
      offline_workers: 0,
      left_workers: 0,
      job_count: 0,
      task_counts: {
        PENDING: 0,
        ASSIGNED: 0,
        RUNNING: 0,
        COMPLETED: 1,
        FAILED: 0,
        REQUEUED: 0,
      },
    },
    workers: [worker()],
    jobs: [],
    tasks: [task()],
    events: [],
    settings: {
      heartbeat_interval_s: 4,
      heartbeat_timeout_s: 15,
      lease_s: 45,
      join_token_ttl_hours: 12,
      max_chunk: 1_000_000,
      max_tasks_per_job: 200,
      benchmark_iters: 200_000,
      max_inflight: 1,
    },
    config: {
      lan_ip: "127.0.0.1",
      frontend_port: 5173,
      backend_port: 8080,
      note: "",
      scheduler: "eager",
    },
    ...overrides,
  } as DashboardData;
}

function props(data: DashboardData = dashboard()): PanelProps {
  return {
    data,
    now: Date.parse("2026-05-01T12:00:00Z"),
    masterToken: "token",
    joinUrl: "http://localhost/join",
    socketState: "open",
    reload: vi.fn(async () => undefined),
    setJoinUrl: vi.fn(),
    reportError: vi.fn(),
    onForget: vi.fn(),
  };
}

describe("predictionSource / reliability / applied labels", () => {
  it("labels untrained, synthetic, trained, and down states honestly", () => {
    expect(predictionSource(null, "down")).toBe("Deterministic Fallback");
    expect(
      predictionSource(
        {
          applied: false,
          recommended_worker_id: "w",
          task_id: null,
          reasons: [],
          workers: [],
          models: { duration_trained: false, failure_trained: false },
        },
        "ready",
      ),
    ).toBe("Demonstration Prediction");
    expect(
      predictionSource(
        {
          applied: false,
          recommended_worker_id: "w",
          task_id: null,
          reasons: [],
          workers: [],
          models: { duration_trained: true, failure_trained: false, data_source: "synthetic" },
        },
        "ready",
      ),
    ).toBe("Demonstration Model");
    expect(
      predictionSource(
        {
          applied: false,
          recommended_worker_id: "w",
          task_id: null,
          reasons: [],
          workers: [],
          models: { duration_trained: true, failure_trained: true, data_source: "measured" },
        },
        "ready",
      ),
    ).toBe("Trained ML");
  });

  it("computes reliability from verified vs failed/expired attempts", () => {
    expect(workerReliability("worker-a", []).label).toBe("Not enough data");
    expect(
      workerReliability("worker-a", [
        task({
          attempts: [
            {
              id: "a1",
              worker_id: "worker-a",
              attempt_number: 1,
              status: "completed",
              started_at: "2026-05-01T00:00:00Z",
              finished_at: "2026-05-01T00:00:01Z",
              result_valid: true,
              result_value: 1,
              elapsed_ms: 11,
              reason: null,
            },
            {
              id: "a2",
              worker_id: "worker-a",
              attempt_number: 2,
              status: "expired",
              started_at: "2026-05-01T00:00:00Z",
              finished_at: null,
              result_valid: null,
              result_value: null,
              elapsed_ms: null,
              reason: null,
            },
          ],
        }),
      ]).label,
    ).toBe("50%");
  });

  it("does not claim Java applied a recommendation without an AI decision record", () => {
    expect(
      javaAppliedLabel(
        {
          applied: false,
          recommended_worker_id: "worker-a",
          task_id: "t1",
          reasons: ["best"],
          workers: [],
          models: { duration_trained: false, failure_trained: false },
        },
        [],
      ),
    ).toBe("Recommendation only · Java assigns at claim time");
    expect(
      javaAppliedLabel(
        {
          applied: false,
          recommended_worker_id: "worker-a",
          task_id: "t1",
          reasons: ["best"],
          workers: [],
          models: { duration_trained: false, failure_trained: false },
        },
        [
          {
            id: "d1",
            task_id: "t1",
            worker_id: "worker-a",
            mode: "ai",
            decision: "ai-assisted",
            reason: "ok",
            predicted_ms: 9,
            created_at: "2026-05-01T00:00:00Z",
          },
        ],
      ),
    ).toBe("Java recorded an AI-assisted claim");
  });

  it("keeps demonstration rows as a fixed synthetic set", () => {
    const rows = demonstrationTrainRows(24);
    expect(rows).toHaveLength(24);
    expect(rows[0]).toMatchObject({ complexity: 1000, became_unavailable: true });
  });
});

describe("Scheduler Live Network dashboard", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            applied: false,
            recommended_worker_id: "worker-a",
            task_id: "t1",
            reasons: ["Faster measured CPU benchmark for this workload."],
            workers: [
              {
                worker_id: "worker-a",
                eligible: true,
                suitability: 0.94,
                failure_risk: 0.1,
                predicted_ms: 9,
                duration_method: "heuristic",
                expected_ms: 9,
              },
            ],
            models: {
              duration_trained: false,
              failure_trained: false,
              data_source: null,
              duration_model: null,
              duration_holdout_mae_ms: null,
              duration_rows: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("renders the five sections and honest untrained prediction labels", async () => {
    render(<Scheduler {...props()} />);
    expect(screen.getByText("Network Overview")).toBeTruthy();
    expect(screen.getByText("Scheduling Strategy")).toBeTruthy();
    expect(screen.getByText("AI Scheduling Intelligence")).toBeTruthy();
    expect(screen.getByText("Contributor Performance")).toBeTruthy();
    expect(screen.getByText("Allocation Decision History")).toBeTruthy();
    expect(screen.getByText("Assignment Authority: Java Coordinator")).toBeTruthy();

    await waitFor(() => {
      expect(screen.getAllByText("Demonstration Prediction").length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Recommendation only/)).toBeTruthy();
    expect(screen.getAllByText("Worker A").length).toBeGreaterThan(0);
    expect(screen.getByText("No allocation decisions yet.")).toBeTruthy();
    expect(screen.getByText(/No comparable measured trials yet/)).toBeTruthy();
  });

  it("switches scheduling mode through the existing API", async () => {
    const view = props();
    render(<Scheduler {...view} />);
    fireEvent.click(screen.getByRole("button", { name: /AI Scheduling/i }));
    await waitFor(() => {
      expect(api.setScheduleMode).toHaveBeenCalledWith("s1", "token", "ai");
    });
    expect(view.reload).toHaveBeenCalled();
  });

  it("shows Deterministic Fallback when the AI service is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    render(<Scheduler {...props()} />);
    await waitFor(() => {
      expect(screen.getAllByText("Deterministic Fallback").length).toBeGreaterThan(0);
    });
  });
});
