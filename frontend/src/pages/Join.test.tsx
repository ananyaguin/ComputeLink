import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import { openSocket } from "../socket";
import { Join } from "./Join";

vi.mock("../socket", () => ({
  openSocket: vi.fn(() => () => undefined),
}));

vi.mock("../offline", () => ({
  drainResults: vi.fn(async () => ({ sent: 0, failed: 0, remaining: 0 })),
  pendingResultCount: vi.fn(async () => 0),
  queueResult: vi.fn(async () => undefined),
  saveCheckpoint: vi.fn(async () => undefined),
  loadCheckpoint: vi.fn(async () => null),
  clearCheckpoint: vi.fn(async () => undefined),
  clearActiveWork: vi.fn(async () => undefined),
  saveActiveWork: vi.fn(async () => undefined),
  syncCheckpoint: vi.fn(async () => "none"),
  getRecoverySnapshot: vi.fn(async () => ({
    available: false,
    task: null,
    jobName: "",
    lastCheckpointAt: null,
    completedUnits: 0,
    pendingResults: 0,
    localChunks: 0,
    message: "",
  })),
  getSyncStats: vi.fn(async () => ({
    workerId: "worker-1",
    pending: 0,
    synced: 0,
    failed: 0,
    lastSyncAt: null,
    lastError: null,
  })),
  discardLocalWork: vi.fn(async () => undefined),
  recordLocalChunk: vi.fn(async () => undefined),
  tryAcquireWorkLock: vi.fn(async () => true),
  refreshWorkLock: vi.fn(() => undefined),
  releaseWorkLock: vi.fn(() => undefined),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    api: {
      invitation: vi.fn(async () => ({
        session_id: "abc123def456abc123def456abc123de",
        name: "Lab session",
        description: "",
        status: "created",
        work_description: "long work description",
        consent: "long consent paragraph",
        connected_workers: 0,
        join_token_expires_at: "2099-01-01T00:00:00Z",
      })),
      joinInfo: vi.fn(),
      register: vi.fn(async () => ({
        user: { id: "user-1", email: "ada@example.com", display_name: "Ada" },
        token: "user-token",
      })),
      login: vi.fn(async () => ({
        user: { id: "user-1", email: "ada@example.com", display_name: "Ada" },
        token: "user-token",
      })),
      join: vi.fn(async () => ({
        worker_id: "worker-1",
        worker_token: "worker-token",
        display_name: "Ada",
        session_status: "created",
        heartbeat_interval_s: 60,
        benchmark_iters: 1,
      })),
      heartbeat: vi.fn(async () => ({
        heartbeat_interval_s: 60,
        session_status: "created",
        status: "online",
        max_inflight: 1,
        completed_tasks: 0,
      })),
      capabilities: vi.fn(async () => ({})),
      claim: vi.fn(async () => ({ task: null })),
      invitationOffers: vi.fn(async () => []),
      sessionOffers: vi.fn(async () => []),
      acceptJob: vi.fn(async () => ({})),
      startJob: vi.fn(async () => ({})),
      stopJob: vi.fn(async () => ({})),
      workHistory: vi.fn(async () => []),
      me: vi.fn(async () => ({ id: "user-1", email: "ada@example.com", display_name: "Ada" })),
      membership: vi.fn(async () => ({
        session_id: "abc123def456abc123def456abc123de",
        name: "Lab session",
        session_status: "created",
        membership: "none",
        worker_id: null,
        display_name: null,
        paused: false,
        heartbeat_interval_s: 60,
        benchmark_iters: 1,
        benchmark_ms: null,
        completed_tasks: 0,
      })),
      reconnect: vi.fn(async () => ({
        worker_id: "worker-1",
        worker_token: "rotated-token",
        display_name: "Ada",
        session_status: "created",
        heartbeat_interval_s: 60,
        benchmark_iters: 1,
      })),
      pause: vi.fn(async () => undefined),
      resume: vi.fn(async () => undefined),
      leave: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
      progress: vi.fn(async () => undefined),
      logout: vi.fn(async () => undefined),
      contributorSummary: vi.fn(async () => ({
        display_name: "Ada",
        email: "ada@example.com",
        available_jobs: 0,
        active_contributions: 0,
        completed_tasks: 0,
        pending_reviews: 0,
        approved_submissions: 0,
        rejected_submissions: 0,
        device_status: "online",
      })),
      mySubmissions: vi.fn(async () => []),
      notifications: vi.fn(async () => []),
      humanResult: vi.fn(async () => ({ valid: true, status: "ok", task_id: "t", reason: "" })),
      saveDraft: vi.fn(async () => ({ task_id: "t", text: "", updated_at: null })),
      loadDraft: vi.fn(async () => ({ task_id: "t", text: "", updated_at: null })),
    },
  };
});

const { api } = await import("../api");

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

async function openInvitation() {
  render(<Join sessionId="" token="invite-token" />);
  expect(await screen.findByRole("heading", { name: "Lab session" })).toBeTruthy();
}

describe("Join invitation", () => {
  it("keeps register and join in separate forms and hides the long explanation", async () => {
    await openInvitation();
    expect(screen.queryByText("long consent paragraph")).toBeNull();
    expect(screen.getByText(/Joining does not start computation/)).toBeTruthy();
    expect(screen.getByText(/The owner has not published a job/)).toBeTruthy();
    const forms = document.querySelectorAll("form");
    expect(forms).toHaveLength(2);
    expect(forms[0].parentElement).toBe(forms[1].parentElement);
    expect(forms[0].querySelector("form")).toBeNull();
  });

  it("registers without joining and stays on the invitation", async () => {
    await openInvitation();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "Ada@Example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Signed in as Ada · ada@example.com")).toBeTruthy();
    expect(api.register).toHaveBeenCalledWith("ada@example.com", "password1", "Ada");
    expect(api.join).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Lab session" })).toBeTruthy();
    expect(localStorage.getItem("computelink-account")).toContain("user-token");
  });

  it("shows a duplicate email on the register form", async () => {
    vi.mocked(api.register).mockRejectedValueOnce(new ApiError(409, "an account with that email already exists"));
    await openInvitation();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toContain("an account with that email already exists");
    expect(screen.getByRole("button", { name: "Create account" })).toBeTruthy();
    expect(api.join).not.toHaveBeenCalled();
  });

  it("logs in without returning to register or dropping the invitation", async () => {
    await openInvitation();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(screen.queryByLabelText("Name")).toBeNull();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Log in" }).at(-1)!);
    expect(await screen.findByText("Signed in as Ada · ada@example.com")).toBeTruthy();
    expect(api.login).toHaveBeenCalledWith("ada@example.com", "password1");
    expect(api.join).not.toHaveBeenCalled();
  });

  it("shows an invalid login on the login form", async () => {
    vi.mocked(api.login).mockRejectedValueOnce(new ApiError(401, "invalid email or password"));
    await openInvitation();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Log in" }).at(-1)!);
    expect((await screen.findByRole("alert")).textContent).toContain("invalid email or password");
    expect(screen.getByRole("button", { name: "Register" })).toBeTruthy();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });

  it("shows a network failure without leaving the invitation", async () => {
    vi.mocked(api.register).mockRejectedValueOnce(new Error("Failed to fetch"));
    await openInvitation();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Failed to fetch");
    expect(screen.getByRole("heading", { name: "Lab session" })).toBeTruthy();
  });

  it("shows an expired invitation", async () => {
    vi.mocked(api.invitation).mockRejectedValueOnce(new Error("This invitation has expired."));
    render(<Join sessionId="" token="invite-token" />);
    expect((await screen.findByRole("alert")).textContent).toContain("This invitation has expired.");
    expect(screen.queryByRole("button", { name: "Create account" })).toBeNull();
  });

  it("joins only after consent and opens the contributor view", async () => {
    await openInvitation();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Signed in as Ada · ada@example.com")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Join" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree/ }));
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByRole("button", { name: "Start Contribution" })).toBeTruthy();
    expect(api.join).toHaveBeenCalledWith(
      "abc123def456abc123def456abc123de",
      expect.objectContaining({ token: "invite-token", consent: true, contribution_limit: 1 }),
      "user-token",
    );
    expect(screen.getByText(/Lab session/)).toBeTruthy();
    expect(screen.getByTestId("contributor-dashboard")).toBeTruthy();
  });
});

const sessionId = "abc123def456abc123def456abc123de";

function activeMembership(workerId = "worker-1") {
  vi.mocked(api.membership).mockResolvedValue({
    session_id: sessionId,
    name: "Lab session",
    session_status: "created",
    membership: "active",
    worker_id: workerId,
    display_name: "Ada",
    paused: false,
    heartbeat_interval_s: 60,
    benchmark_iters: 1,
    benchmark_ms: 12,
    completed_tasks: 4,
  });
}

function storeAccount() {
  localStorage.setItem(
    "computelink-account",
    JSON.stringify({ id: "user-1", email: "ada@example.com", displayName: "Ada", token: "user-token" }),
  );
}

function storeWorker(workerId = "worker-1", workerToken = "worker-token") {
  const creds = {
    sessionId,
    workerId,
    workerToken,
    displayName: "Ada",
    heartbeatIntervalS: 60,
    benchmarkIters: 1,
    benchmarkDone: true,
    benchmarkMs: 12,
    hardwareConcurrency: 8,
    deviceMemoryGb: null,
    browser: "Chrome",
    deviceType: "mobile",
  };
  localStorage.setItem(`swarm-ai-worker:${sessionId}`, JSON.stringify(creds));
}

describe("Returning contributor", () => {
  it("opens the dashboard when the account is already a member", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByTestId("contributor-dashboard")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start Contribution" })).toBeTruthy();
    expect(screen.getByText("Verified contributions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
    expect(api.join).not.toHaveBeenCalled();
    expect(api.reconnect).not.toHaveBeenCalled();
    expect(openSocket).toHaveBeenCalledWith(
      sessionId,
      { role: "worker", worker_id: "worker-1", worker_token: "worker-token" },
      expect.any(Function),
      expect.any(Function),
    );
  });

  it("refreshes into the same worker without joining again", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    const first = render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByTestId("contributor-dashboard")).toBeTruthy();
    first.unmount();
    render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByTestId("contributor-dashboard")).toBeTruthy();
    expect(api.join).not.toHaveBeenCalled();
    expect(localStorage.getItem(`swarm-ai-worker:${sessionId}`)).toContain("worker-1");
  });

  it("rotates the worker token when the membership is active but this browser has no worker secret", async () => {
    storeAccount();
    activeMembership();
    render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByTestId("contributor-dashboard")).toBeTruthy();
    expect(api.join).not.toHaveBeenCalled();
    expect(api.reconnect).toHaveBeenCalledWith(sessionId, "invite-token", "user-token");
    expect(localStorage.getItem(`swarm-ai-worker:${sessionId}`)).toContain("rotated-token");
    expect(localStorage.getItem(`swarm-ai-worker:${sessionId}`)).toContain("worker-1");
  });

  it("restores the invitation after login and skips the join form for an existing member", async () => {
    vi.mocked(api.membership).mockImplementation(async () => {
      if (!localStorage.getItem("computelink-account")) {
        return {
          session_id: sessionId,
          name: "Lab session",
          session_status: "created",
          membership: "none",
          worker_id: null,
          display_name: null,
          paused: false,
          heartbeat_interval_s: 60,
          benchmark_iters: 1,
          benchmark_ms: null,
          completed_tasks: 0,
        };
      }
      return {
        session_id: sessionId,
        name: "Lab session",
        session_status: "created",
        membership: "active",
        worker_id: "worker-1",
        display_name: "Ada",
        paused: false,
        heartbeat_interval_s: 60,
        benchmark_iters: 1,
        benchmark_ms: 12,
        completed_tasks: 1,
      };
    });
    await openInvitation();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Log in" }).at(-1)!);
    expect(await screen.findByTestId("contributor-dashboard")).toBeTruthy();
    expect(api.join).not.toHaveBeenCalled();
    expect(api.reconnect).toHaveBeenCalled();
  });

  it("shows the join form after an intentional leave instead of reconnecting", async () => {
    storeAccount();
    storeWorker();
    vi.mocked(api.membership).mockResolvedValue({
      session_id: sessionId,
      name: "Lab session",
      session_status: "created",
      membership: "left",
      worker_id: null,
      display_name: null,
      paused: false,
      heartbeat_interval_s: 60,
      benchmark_iters: 1,
      benchmark_ms: null,
      completed_tasks: 0,
    });
    render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByRole("button", { name: "Join" })).toBeTruthy();
    expect(api.reconnect).not.toHaveBeenCalled();
    expect(api.join).not.toHaveBeenCalled();
    expect(localStorage.getItem(`swarm-ai-worker:${sessionId}`)).toBeNull();
  });

  it("asks before leaving and does not leave when confirmation is declined", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    render(<Join sessionId="" token="invite-token" />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave session" }));
    expect(api.leave).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Leave session" }));
    await vi.waitFor(() => expect(api.leave).toHaveBeenCalledWith("worker-1", "worker-token"));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/account"));
  });

  it("shows device assessment cards on My Device", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    render(<Join sessionId="" token="invite-token" />);
    fireEvent.click(await screen.findByRole("button", { name: "My Device" }));
    expect(await screen.findByTestId("device-assessment")).toBeTruthy();
    expect(screen.getByText("CPU")).toBeTruthy();
    expect(screen.getByText("Memory")).toBeTruthy();
    expect(screen.getByText("GPU")).toBeTruthy();
    expect(screen.getByText("Browser")).toBeTruthy();
    expect(screen.getByText(/AI Device Assessment/i)).toBeTruthy();
    const details = screen.getByText("Connection & sync details").closest("details");
    expect(details?.open).toBe(false);
  });

  it("shows published jobs and does not claim until the contributor starts", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    vi.mocked(api.heartbeat).mockResolvedValue({
      heartbeat_interval_s: 60,
      session_status: "active",
      status: "online",
      max_inflight: 1,
      completed_tasks: 0,
      ok: true,
      missed_heartbeats: 0,
      server_time: "2026-01-01T00:00:00Z",
    });
    const offer = {
      job_id: "job-1",
      project_name: "Study",
      job_name: "Range scan",
      category: "mathematical",
      category_label: "Mathematical",
      kind: "hash_chain",
      explanation: "Fold a checksum.",
      purpose: "Confirm the range.",
      calculates: "A checksum.",
      input_note: "A numeric range.",
      output_note: "One number.",
      privacy: "No private file.",
      requirements_note: "Browser reports only.",
      checkpoint_note: "This range can resume.",
      min_cores: 1,
      min_memory_gb: null,
      gpu: false,
      eligible: true,
      eligibility: "This browser meets the published requirements.",
      accepted: false,
      contributing: false,
      contribution_limit: 1,
      task_count: 2,
      completed_tasks: 0,
      status: "queued",
    };
    vi.mocked(api.invitationOffers).mockResolvedValue([offer]);
    vi.mocked(api.sessionOffers).mockResolvedValue([offer]);
    vi.mocked(api.acceptJob).mockResolvedValue({ ...offer, accepted: true });
    vi.mocked(api.startJob).mockResolvedValue({ ...offer, accepted: true, contributing: true });
    render(<Join sessionId="" token="invite-token" />);
    fireEvent.click(await screen.findByRole("button", { name: "Available Work" }));
    expect(await screen.findByText("Range scan")).toBeTruthy();
    expect(screen.queryByText("No computational work is available in this session yet. The owner has not published a job for contributors.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select job" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept & Start Work" }));
    await vi.waitFor(() => expect(api.acceptJob).toHaveBeenCalled());
    await vi.waitFor(() => expect(api.startJob).toHaveBeenCalled());
    await vi.waitFor(() => expect(api.claim).toHaveBeenCalled(), { timeout: 4000 });
  });

  it("shows a temporary disconnect without offering join", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<Join sessionId="" token="invite-token" />);
    expect((await screen.findByTestId("contributor-status")).textContent).toBe("Temporarily disconnected");
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
    expect(api.claim).not.toHaveBeenCalled();
    online.mockRestore();
  });

  it("drops an expired account back to login without using the worker secret", async () => {
    storeAccount();
    storeWorker();
    vi.mocked(api.me).mockRejectedValueOnce(new ApiError(401, "invalid user token"));
    render(<Join sessionId="" token="invite-token" />);
    expect(await screen.findByRole("button", { name: "Create account" })).toBeTruthy();
    expect(screen.queryByTestId("contributor-dashboard")).toBeNull();
    expect(api.reconnect).not.toHaveBeenCalled();
    expect(localStorage.getItem("computelink-account")).toBeNull();
  });

  it("uses the full width of a small screen without a horizontal page scroll", async () => {
    storeAccount();
    storeWorker();
    activeMembership();
    render(<Join sessionId="" token="invite-token" />);
    const root = await screen.findByTestId("contributor-dashboard");
    expect(root.className).toContain("overflow-x-hidden");
    const main = root.querySelector("main");
    expect(main?.className).toContain("overflow-x-hidden");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth + 1);
  });
});
