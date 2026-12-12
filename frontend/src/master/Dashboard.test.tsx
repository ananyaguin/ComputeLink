import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import type { DashboardData } from "../types";
import { Dashboard, LEGACY_SESSION_MESSAGE } from "./Dashboard";

const MASTER_KEY = "swarm-ai-master";
const closeSocket = vi.fn();

vi.mock("../network", () => ({
  SessionTopology: () => null,
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    api: {
      config: vi.fn(async () => ({
        lan_ip: "127.0.0.1",
        frontend_port: 5173,
        backend_port: 8080,
        note: "",
        scheduler: "eager",
      })),
      createSession: vi.fn(),
      participants: vi.fn(async () => []),
      logout: vi.fn(async () => undefined),
    },
    loadDashboard: vi.fn(),
  };
});

vi.mock("../socket", () => ({
  openSocket: vi.fn(() => closeSocket),
}));

const { loadDashboard, api } = await import("../api");
const { openSocket } = await import("../socket");

const session = {
  id: "0123456789abcdef0123456789abcdef",
  name: "Kept session",
  description: "",
  status: "active" as const,
  created_at: "2026-01-01T00:00:00.000Z",
  started_at: "2026-01-01T00:00:00.000Z",
  stopped_at: null,
  join_token_expires_at: "2026-01-02T00:00:00.000Z",
  connected_workers: 0,
  available_workers: 0,
  paused_workers: 0,
  offline_workers: 0,
  left_workers: 0,
  job_count: 0,
  task_counts: {
    PENDING: 0,
    ASSIGNED: 0,
    RUNNING: 0,
    COMPLETED: 0,
    FAILED: 0,
    REQUEUED: 0,
  },
};

const dashboard: DashboardData = {
  session,
  workers: [],
  jobs: [],
  tasks: [],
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
};

function saveMaster(sessionId: string, masterToken: string) {
  localStorage.setItem(MASTER_KEY, JSON.stringify({ sessionId, masterToken, joinUrl: "" }));
}

describe("Dashboard session restore", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    closeSocket.mockClear();
    vi.mocked(openSocket).mockClear();
    vi.mocked(loadDashboard).mockReset();
    vi.mocked(api.createSession).mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("restores a Java session and keeps its master credentials", async () => {
    saveMaster(session.id, "java-master-token");
    vi.mocked(loadDashboard).mockResolvedValue(dashboard);

    render(<Dashboard />);

    expect(await screen.findByRole("heading", { name: "Kept session" })).toBeTruthy();
    expect(localStorage.getItem(MASTER_KEY)).toContain("java-master-token");
    expect(openSocket).toHaveBeenCalledWith(
      session.id,
      { role: "master", master_token: "java-master-token" },
      expect.any(Function),
      expect.any(Function),
    );
    expect(closeSocket).not.toHaveBeenCalled();
  });

  it("clears a legacy session on 401 and stops polling and the socket", async () => {
    saveMaster("5ceb086ff73442dd8d1de376e1d60ee5", "python-master-token");
    sessionStorage.setItem("swarm-ai-worker:5ceb086ff73442dd8d1de376e1d60ee5", "{\"workerId\":\"w\"}");
    vi.mocked(loadDashboard).mockRejectedValue(new ApiError(401, "invalid master token"));

    render(<Dashboard />);

    expect(await screen.findByText(LEGACY_SESSION_MESSAGE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create Computing Session" })).toBeTruthy();
    expect(localStorage.getItem(MASTER_KEY)).toBeNull();
    expect(sessionStorage.getItem("swarm-ai-worker:5ceb086ff73442dd8d1de376e1d60ee5")).toContain("workerId");
    expect(closeSocket).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(12_000);
    expect(loadDashboard).toHaveBeenCalledTimes(1);
    expect(openSocket).toHaveBeenCalledTimes(1);
  });

  it("ignores a dashboard response that arrives after the 401", async () => {
    saveMaster(session.id, "python-master-token");
    let rejectFirst: (error: unknown) => void = () => {};
    let resolveSecond: (value: DashboardData) => void = () => {};
    vi.mocked(loadDashboard)
      .mockImplementationOnce(() => new Promise((_, reject) => {
        rejectFirst = reject;
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSecond = resolve;
      }));

    render(<Dashboard />);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(loadDashboard).toHaveBeenCalledTimes(2);

    rejectFirst(new ApiError(401, "invalid master token"));
    resolveSecond(dashboard);
    await vi.advanceTimersByTimeAsync(0);

    expect(await screen.findByText(LEGACY_SESSION_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Kept session" })).toBeNull();
  });

  it("creates a new Java session after the saved one is cleared", async () => {
    saveMaster(session.id, "python-master-token");
    vi.mocked(loadDashboard)
      .mockRejectedValueOnce(new ApiError(401, "invalid master token"))
      .mockResolvedValue(dashboard);
    vi.mocked(api.createSession).mockResolvedValue({
      session,
      master_token: "fresh-java-token",
      join_url: "http://127.0.0.1:5173/join/0123456789abcdef0123456789abcdef?token=join",
      lan_ip: "127.0.0.1",
      join_token_expires_at: "2026-01-02T00:00:00.000Z",
    });

    render(<Dashboard />);
    expect(await screen.findByText(LEGACY_SESSION_MESSAGE)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Create Computing Session" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Session" }));

    expect(await screen.findByRole("heading", { name: "Kept session" })).toBeTruthy();
    expect(localStorage.getItem(MASTER_KEY)).toContain("fresh-java-token");
    expect(openSocket).toHaveBeenLastCalledWith(
      session.id,
      { role: "master", master_token: "fresh-java-token" },
      expect.any(Function),
      expect.any(Function),
    );
  });

  it("opens the account menu and logs out of this browser", async () => {
    saveMaster(session.id, "java-master-token");
    localStorage.setItem(
      "computelink-account",
      JSON.stringify({ id: "user", email: "owner@example.com", displayName: "Ada", token: "user-token" }),
    );
    vi.mocked(loadDashboard).mockResolvedValue(dashboard);
    render(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "Kept session" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Account menu for Ada" }));
    expect(screen.getByText("owner@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
    expect(await screen.findByRole("button", { name: "Create Computing Session" })).toBeTruthy();
    expect(api.logout).toHaveBeenCalledWith("user-token");
    expect(localStorage.getItem("computelink-account")).toBeNull();
    expect(localStorage.getItem(MASTER_KEY)).toBeNull();
  });

  it("keeps a valid session when a later load fails for another reason", async () => {
    saveMaster(session.id, "java-master-token");
    vi.mocked(loadDashboard)
      .mockResolvedValueOnce(dashboard)
      .mockRejectedValue(new ApiError(503, "coordinator unavailable"));

    render(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "Kept session" })).toBeTruthy();

    await vi.advanceTimersByTimeAsync(4_000);
    expect(await screen.findByText("coordinator unavailable")).toBeTruthy();
    expect(localStorage.getItem(MASTER_KEY)).toContain("java-master-token");
    expect(screen.getByRole("heading", { name: "Kept session" })).toBeTruthy();
  });
});
