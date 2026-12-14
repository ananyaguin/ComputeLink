import { describe, expect, it } from "vitest";
import { connectionBadge, contributorWorkStats, fleetSummary, ownerContributorState } from "./Fleet";
import type { DashboardData, Task, Worker } from "../types";

function worker(overrides: Partial<Worker> = {}): Worker {
  return {
    id: "w1",
    session_id: "s1",
    display_name: "Dev",
    status: "online",
    device_type: "desktop",
    browser: "Chrome",
    user_agent: "test",
    hardware_concurrency: 8,
    device_memory_gb: 8,
    gpu_available: false,
    benchmark_ms: 12,
    last_task_ms: null,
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
    status: "RUNNING",
    assigned_worker_id: "w1",
    attempt_number: 1,
    lease_expires_at: "2099-01-01T00:00:00Z",
    start: 0,
    end: 10,
    created_at: "2026-05-01T00:00:00Z",
    started_at: "2026-05-01T00:00:00Z",
    completed_at: null,
    result_id: null,
    attempts: [],
    checkpoint_step: 4,
    checkpoint_sum: 10,
    ...overrides,
  } as Task;
}

describe("ownerContributorState", () => {
  const now = Date.parse("2026-05-01T12:00:00Z");

  it("maps online assigned workers to Online and Working", () => {
    expect(ownerContributorState(worker(), [task()], now)).toBe("Online and Working");
    expect(connectionBadge(worker(), [task()], now)).toBe("Online");
  });

  it("maps offline workers with open leases to Working Offline", () => {
    expect(
      ownerContributorState(worker({ status: "offline", socket_connected: false, missed_heartbeats: 3 }), [task()], now),
    ).toBe("Working Offline");
    expect(
      connectionBadge(worker({ status: "offline", socket_connected: false, missed_heartbeats: 3 }), [task()], now),
    ).toBe("Disconnected");
  });

  it("maps expired leases after disconnect to Recovery Required", () => {
    expect(
      ownerContributorState(
        worker({ status: "offline", socket_connected: false, missed_heartbeats: 5 }),
        [task({ lease_expires_at: "2020-01-01T00:00:00Z" })],
        now,
      ),
    ).toBe("Recovery Required");
  });

  it("maps left workers to Completed and idle offline to Disconnected", () => {
    expect(ownerContributorState(worker({ status: "left" }), [], now)).toBe("Completed");
    expect(connectionBadge(worker({ status: "left" }), [], now)).toBe("Left");
    expect(ownerContributorState(worker({ status: "offline", socket_connected: false, missed_heartbeats: 2 }), [], now)).toBe(
      "Disconnected",
    );
  });
});

describe("contributorWorkStats", () => {
  it("hides percentage when the worker has zero assigned tasks", () => {
    expect(contributorWorkStats("w1", [])).toEqual({
      active: 0,
      completed: 0,
      failed: 0,
      totalAssigned: 0,
      percent: null,
    });
  });

  it("counts only valid results as completed and computes percent from assigned tasks", () => {
    const tasks: Task[] = [
      task({
        id: "done",
        status: "COMPLETED",
        assigned_worker_id: null,
        attempts: [{ worker_id: "w1", result_valid: true } as Task["attempts"][number]],
      }),
      task({
        id: "bad",
        status: "FAILED",
        assigned_worker_id: null,
        attempts: [{ worker_id: "w1", result_valid: false } as Task["attempts"][number]],
      }),
      task({ id: "live", status: "RUNNING", assigned_worker_id: "w1", attempts: [] }),
    ];
    const stats = contributorWorkStats("w1", tasks);
    expect(stats.completed).toBe(1);
    expect(stats.failed).toBe(1);
    expect(stats.active).toBe(1);
    expect(stats.totalAssigned).toBe(3);
    expect(stats.percent).toBeCloseTo(33.3, 1);
  });
});

describe("fleetSummary", () => {
  it("aggregates live session counts without hardcoding", () => {
    const now = Date.parse("2026-05-01T12:00:00Z");
    const data = {
      workers: [
        worker({ id: "a", status: "online" }),
        worker({ id: "b", status: "offline", socket_connected: false, missed_heartbeats: 2 }),
        worker({ id: "c", status: "left" }),
      ],
      tasks: [task({ id: "live", assigned_worker_id: "a", status: "RUNNING" })],
      jobs: [],
      session: { id: "s1" },
      events: [],
      settings: {},
      config: {},
    } as unknown as DashboardData;
    const summary = fleetSummary(data, now);
    expect(summary.total).toBe(2);
    expect(summary.online).toBe(1);
    expect(summary.offline).toBe(1);
    expect(summary.active).toBe(1);
  });
});
