import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveWorkspace, taskTitle } from "./LiveWorkspace";
import type { ClaimedTask, Offer } from "../types";
import type { DeviceInfo } from "../device";
import type { WorkerCreds } from "../storage";

vi.mock("../api", () => ({
  api: {
    loadDraft: vi.fn(async () => ({ text: "" })),
    saveDraft: vi.fn(async () => undefined),
  },
}));

vi.mock("../origin", () => ({
  backendOrigin: () => "http://127.0.0.1:8080",
}));

vi.mock("./DeviceAssessment", () => ({
  DeviceAssessmentPanel: () => <div data-testid="device-assessment">device</div>,
}));

const device: DeviceInfo = {
  hardware_concurrency: 8,
  device_memory_gb: 8,
  browser: "Chrome",
  device_type: "desktop",
  user_agent: "test",
  gpu_available: false,
  gpu_adapter: null,
  js_heap_mb: null,
  js_heap_limit_mb: null,
  memory_source: "deviceMemory",
  logical_processors_note: "logical",
};

const creds: WorkerCreds = {
  sessionId: "s1",
  workerId: "w1",
  workerToken: "tok",
  displayName: "Worker A",
  heartbeatIntervalS: 4,
  benchmarkIters: 1000,
  benchmarkDone: true,
  benchmarkMs: 12,
  hardwareConcurrency: 8,
  deviceMemoryGb: 8,
  browser: "Chrome",
  deviceType: "desktop",
};

function task(overrides: Partial<ClaimedTask> = {}): ClaimedTask {
  return {
    task_id: "task-1",
    job_id: "job-1",
    attempt_id: "attempt-1",
    attempt_number: 1,
    lease_token: "lease",
    lease_expires_at: "2099-01-01T00:00:00Z",
    kind: "hash_chain",
    start: 0,
    end: 100,
    seed: 1,
    checkpoint_step: 40,
    checkpoint_sum: 9,
    ...overrides,
  };
}

function offer(overrides: Partial<Offer> = {}): Offer {
  return {
    job_id: "job-1",
    job_name: "Hash job",
    project_name: "Demo",
    category: "math",
    category_label: "Math",
    kind: "hash_chain",
    work_mode: "automatic",
    explanation: "Compute a hash chain.",
    purpose: "Demo",
    calculates: "hashes",
    input_note: "range",
    output_note: "checksum",
    privacy: "local",
    min_cores: 2,
    min_memory_gb: null,
    gpu: false,
    requirements_note: "",
    eligibility: "Eligible",
    eligible: true,
    checkpoint_note: "yes",
    contribution_limit: 1,
    accepted: true,
    contributing: true,
    completed_tasks: 0,
    task_count: 10,
    status: "running",
    assessment: null,
    ...overrides,
  };
}

const baseProps = {
  status: "executing" as const,
  connection: "Connected",
  online: true,
  fraction: 0.4,
  activity: ["Task received.", "Execution started.", "Checkpoint saved."],
  offers: [offer()],
  device,
  benchmarkMs: 12,
  creds,
  heartbeatAt: "just now",
  participation: "active" as const,
  recovery: null,
  syncStats: null,
  pendingOffline: 0,
  error: "",
  resultPreview: null,
  startedAt: Date.now() - 5000,
  lastCheckpointAt: new Date().toISOString(),
  submissions: [],
  onBrowseJobs: vi.fn(),
  onPause: vi.fn(),
  onResume: vi.fn(),
  onSynchronize: vi.fn(),
  onResumeRecovery: vi.fn(),
  onDiscardLocal: vi.fn(),
  onRetry: vi.fn(),
  onHumanSubmit: vi.fn(async () => undefined),
  onHumanDraft: vi.fn(async () => undefined),
};

describe("LiveWorkspace", () => {
  afterEach(() => cleanup());

  it("shows real adapter progress for an active math task", () => {
    render(<LiveWorkspace {...baseProps} current={task()} />);
    expect(screen.getByTestId("live-workspace")).toBeTruthy();
    expect(screen.getByTestId("live-progress-percent").textContent).toBe("40%");
    expect(screen.getByText("Hash job")).toBeTruthy();
    expect(screen.getByText(/Live execution/i)).toBeTruthy();
    expect(screen.getByText("Task received.")).toBeTruthy();
    expect(screen.queryByText(/animate-pulse/)).toBeNull();
  });

  it("does not show a fake pulse bar while waiting for a lease", () => {
    render(<LiveWorkspace {...baseProps} current={null} status="waiting" />);
    expect(screen.getByTestId("live-workspace-idle")).toBeTruthy();
    expect(screen.getByText(/Waiting for the Java coordinator/i)).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("surfaces claim/start errors with retry", () => {
    render(
      <LiveWorkspace
        {...baseProps}
        current={null}
        error="The coordinator is unreachable at http://127.0.0.1:8080."
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/unreachable/i);
    expect(screen.getByRole("button", { name: /Retry connection/i })).toBeTruthy();
  });

  it("titles image and video workloads specifically", () => {
    expect(taskTitle(task({ kind: "image_processing", operation: "grayscale", x0: 0, y0: 0, x1: 8, y1: 8 }))).toMatch(
      /Image grayscale/,
    );
    expect(taskTitle(task({ kind: "video_processing", start: 10, end: 20 }))).toMatch(/Video frames/);
    expect(taskTitle(task({ kind: "render_3d", tile: 3, scene: "room" }))).toMatch(/3D tile/);
  });
});
