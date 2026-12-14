import { backendOrigin } from "./origin";
import type {
  AssistantReply,
  ClaimedTask,
  Config,
  ContributorSummary,
  CreatedSession,
  DashboardData,
  EventLog,
  Heartbeat,
  ImageTile,
  ImportConfirm,
  ImportPreview,
  Job,
  JobProgressBreakdown,
  JoinInfo,
  NotificationItem,
  Offer,
  OwnerSummary,
  ProjectInfo,
  JoinResult,
  MemberSession,
  Membership,
  Participant,
  RecoverAck,
  ResultAck,
  Session,
  Settings,
  Submission,
  Task,
  WorkItem,
  WorkloadInfo,
  Worker,
} from "./types";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function encodePixels(bytes: Uint8Array): string {
  let binary = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

function messageFrom(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object" || !("detail" in body)) return fallback;
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item && typeof item.msg === "string") {
          return item.msg;
        }
        return "invalid input";
      })
      .join("; ");
  }
  return fallback;
}

type Options = {
  method?: string;
  token?: string;
  tokenHeader?: string;
  userToken?: string;
  body?: unknown;
};

function unreachable(): ApiError {
  return new ApiError(
    0,
    `The coordinator is unreachable at ${backendOrigin()}. Start the backend and allow that port on this network.`,
  );
}

async function request<T>(path: string, options: Options = {}): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.token && options.tokenHeader) headers.set(options.tokenHeader, options.token);
  if (options.userToken) headers.set("X-User-Token", options.userToken);
  let response: Response;
  try {
    response = await fetch(`${backendOrigin()}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw unreachable();
  }
  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(response.status, messageFrom(payload, response.statusText || "request failed"));
  }
  return (await response.json()) as T;
}

function master(token: string) {
  return { token, tokenHeader: "X-Master-Token" };
}

async function workerRequest<T>(path: string, workerId: string, token: string, options: Options = {}): Promise<T> {
  const headers = new Headers();
  headers.set("X-Worker-Token", token);
  headers.set("X-Worker-Id", workerId);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${backendOrigin()}${path}`, {
      method: options.method ?? "POST",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw unreachable();
  }
  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(response.status, messageFrom(payload, response.statusText || "request failed"));
  }
  return (await response.json()) as T;
}

export const api = {
  health: () => request<{ ok: boolean }>("/api/health"),
  config: () => request<Config>("/api/config"),
  settings: () => request<Settings>("/api/settings"),
  register: (email: string, password: string, displayName: string) =>
    request<{ user: { id: string; email: string; display_name: string }; token: string }>("/api/accounts", {
      method: "POST",
      body: { email, password, display_name: displayName },
    }),
  login: (email: string, password: string) =>
    request<{ user: { id: string; email: string; display_name: string }; token: string }>("/api/accounts/login", {
      method: "POST",
      body: { email, password },
    }),
  logout: async (token: string) => {
    await fetch(`${backendOrigin()}/api/accounts/logout`, { method: "POST", headers: { "X-User-Token": token } });
  },
  me: (token: string) => request<{ id: string; email: string; display_name: string }>("/api/accounts/me", { userToken: token }),
  membership: (invitationToken: string, userToken: string) =>
    request<Membership>(`/api/invitations/${encodeURIComponent(invitationToken)}/membership`, { userToken }),
  reconnect: (sessionId: string, joinToken: string, userToken: string) =>
    request<JoinResult>(`/api/sessions/${sessionId}/reconnect`, {
      method: "POST",
      userToken,
      body: { token: joinToken },
    }),
  mySessions: (token: string) =>
    request<MemberSession[]>("/api/accounts/sessions", { userToken: token }),
  createSession: (name: string, description: string, userToken?: string, maxParticipants?: number) =>
    request<CreatedSession>("/api/sessions", {
      method: "POST",
      userToken,
      body: { name, description, max_participants: maxParticipants ?? null },
    }),
  session: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}`, master(token)),
  start: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}/start`, { method: "POST", ...master(token) }),
  pauseSession: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}/pause`, { method: "POST", ...master(token) }),
  resumeSession: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}/resume`, { method: "POST", ...master(token) }),
  complete: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}/complete`, { method: "POST", ...master(token) }),
  stop: (sessionId: string, token: string) =>
    request<Session>(`/api/sessions/${sessionId}/stop`, { method: "POST", ...master(token) }),
  participants: (sessionId: string, token: string) =>
    request<Participant[]>(`/api/sessions/${sessionId}/participants`, master(token)),
  removeParticipant: (sessionId: string, userId: string, token: string) =>
    request<Participant>(`/api/sessions/${sessionId}/participants/${userId}/remove`, { method: "POST", ...master(token) }),
  rotateJoin: (sessionId: string, token: string) =>
    request<{ join_url: string; lan_ip: string; join_token_expires_at: string }>(
      `/api/sessions/${sessionId}/join-token`,
      { method: "POST", ...master(token) },
    ),
  workers: (sessionId: string, token: string) =>
    request<Worker[]>(`/api/sessions/${sessionId}/workers`, master(token)),
  jobs: (sessionId: string, token: string) =>
    request<Job[]>(`/api/sessions/${sessionId}/jobs`, master(token)),
  createJob: (sessionId: string, token: string, body: Record<string, unknown>) =>
    request<Job>(`/api/sessions/${sessionId}/jobs`, { method: "POST", ...master(token), body }),
  uploadImportPackage: async (sessionId: string, token: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const headers = new Headers();
    headers.set("X-Master-Token", token);
    let response: Response;
    try {
      response = await fetch(`${backendOrigin()}/api/sessions/${sessionId}/imports`, {
        method: "POST",
        headers,
        body,
      });
    } catch {
      throw unreachable();
    }
    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      throw new ApiError(response.status, messageFrom(payload, "Import upload failed."));
    }
    return (await response.json()) as ImportPreview;
  },
  listImports: (sessionId: string, token: string) =>
    request<ImportPreview[]>(`/api/sessions/${sessionId}/imports`, master(token)),
  confirmImport: (packageId: string, token: string) =>
    request<ImportConfirm>(`/api/imports/${packageId}/confirm`, {
      method: "POST",
      ...master(token),
    }),
  jobProgressBreakdown: (jobId: string, token: string) =>
    request<JobProgressBreakdown>(`/api/jobs/${jobId}/progress-breakdown`, master(token)),
  exportJob: async (jobId: string, token: string) => {
    const headers = new Headers();
    headers.set("X-Master-Token", token);
    let response: Response;
    try {
      response = await fetch(`${backendOrigin()}/api/jobs/${jobId}/export`, { headers });
    } catch {
      throw unreachable();
    }
    if (!response.ok) {
      throw new ApiError(response.status, "Export failed.");
    }
    return response.blob();
  },
  uploadAsset: async (sessionId: string, token: string, file: File, kind: "image" | "video") => {
    const body = new FormData();
    body.append("file", file);
    body.append("kind", kind);
    const headers = new Headers();
    headers.set("X-Master-Token", token);
    let response: Response;
    try {
      response = await fetch(`${backendOrigin()}/api/sessions/${sessionId}/assets`, {
        method: "POST",
        headers,
        body,
      });
    } catch {
      throw unreachable();
    }
    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      throw new ApiError(response.status, messageFrom(payload, "Upload failed."));
    }
    return (await response.json()) as {
      id: string;
      kind: string;
      content_type: string;
      byte_size: number;
      original_name: string;
      width: number | null;
      height: number | null;
    };
  },
  workloads: () => request<WorkloadInfo[]>("/api/workloads"),
  projects: (sessionId: string, token: string) =>
    request<ProjectInfo[]>(`/api/sessions/${sessionId}/projects`, master(token)),
  createProject: (sessionId: string, token: string, name: string, description: string) =>
    request<ProjectInfo>(`/api/sessions/${sessionId}/projects`, {
      method: "POST",
      ...master(token),
      body: { name, description },
    }),
  publishJob: (jobId: string, token: string) =>
    request<Job>(`/api/jobs/${jobId}/publish`, { method: "POST", ...master(token) }),
  pauseJob: (jobId: string, token: string) =>
    request<Job>(`/api/jobs/${jobId}/pause`, { method: "POST", ...master(token) }),
  resumeJob: (jobId: string, token: string) =>
    request<Job>(`/api/jobs/${jobId}/resume`, { method: "POST", ...master(token) }),
  cancelJob: (jobId: string, token: string) =>
    request<Job>(`/api/jobs/${jobId}/cancel`, { method: "POST", ...master(token) }),
  invitationOffers: (token: string, userToken?: string) =>
    request<Offer[]>(`/api/invitations/${encodeURIComponent(token)}/offers`, { userToken }),
  sessionOffers: (sessionId: string, userToken: string) =>
    request<Offer[]>(`/api/sessions/${sessionId}/offers`, { userToken }),
  acceptJob: (sessionId: string, jobId: string, userToken: string) =>
    request<Offer>(`/api/sessions/${sessionId}/jobs/${jobId}/accept`, { method: "POST", userToken }),
  startJob: (sessionId: string, jobId: string, userToken: string) =>
    request<Offer>(`/api/sessions/${sessionId}/jobs/${jobId}/start`, { method: "POST", userToken }),
  stopJob: (sessionId: string, jobId: string, userToken: string) =>
    request<Offer>(`/api/sessions/${sessionId}/jobs/${jobId}/stop`, { method: "POST", userToken }),
  workHistory: (workerId: string, token: string) =>
    request<WorkItem[]>(`/api/workers/${workerId}/work`, { token, tokenHeader: "X-Worker-Token" }),
  jobTiles: (jobId: string, token: string) => request<ImageTile[]>(`/api/jobs/${jobId}/tiles`, master(token)),
  testDisconnect: (sessionId: string, token: string, workerId: string) =>
    request<{ ok: boolean; worker_id: string; status: string }>(`/api/sessions/${sessionId}/test-disconnect`, {
      method: "POST",
      ...master(token),
      body: { worker_id: workerId },
    }),
  tasks: (sessionId: string, token: string) =>
    request<Task[]>(`/api/sessions/${sessionId}/tasks`, master(token)),
  events: (sessionId: string, token: string) =>
    request<EventLog[]>(`/api/sessions/${sessionId}/events`, master(token)),
  saveSettings: (sessionId: string, token: string, body: Settings) =>
    request<Settings>(`/api/sessions/${sessionId}/settings`, { method: "PUT", ...master(token), body }),
  requeue: (taskId: string, token: string) =>
    request<Task>(`/api/tasks/${taskId}/requeue`, { method: "POST", ...master(token) }),
  recover: (sessionId: string, token: string) =>
    request<RecoverAck>(`/api/sessions/${sessionId}/recover`, { method: "POST", ...master(token) }),
  trainSchedule: (sessionId: string, token: string) =>
    request<Record<string, unknown>>(`/api/sessions/${sessionId}/schedule/train`, {
      method: "POST",
      ...master(token),
    }),
  scheduleDecisions: (sessionId: string, token: string) =>
    request<
      {
        id: string;
        task_id: string;
        worker_id: string;
        mode: string;
        decision: string;
        reason: string;
        predicted_ms: number | null;
        created_at: string;
      }[]
    >(`/api/sessions/${sessionId}/schedule/decisions`, master(token)),
  scheduleMode: (sessionId: string, token: string) =>
    request<{ mode: string; source: string; note: string }>(`/api/sessions/${sessionId}/schedule/mode`, master(token)),
  setScheduleMode: (sessionId: string, token: string, mode: string) =>
    request<{ mode: string; source: string; note: string }>(`/api/sessions/${sessionId}/schedule/mode`, {
      method: "PUT",
      ...master(token),
      body: { mode },
    }),
  listBenchmarkTrials: (sessionId: string, token: string) =>
    request<
      {
        id: string;
        mode: string;
        workload: string;
        job_id: string | null;
        worker_count: number;
        task_count: number;
        completed_tasks: number;
        failed_tasks: number;
        straggler_events: number;
        wall_ms: number | null;
        median_task_ms: number | null;
        average_task_ms: number | null;
        single_device_baseline_ms: number | null;
        note: string;
        created_at: string;
      }[]
    >(`/api/sessions/${sessionId}/benchmark/trials`, master(token)),
  saveBenchmarkTrial: (sessionId: string, token: string, body: Record<string, unknown>) =>
    request<{
      id: string;
      mode: string;
      workload: string;
      job_id: string | null;
      worker_count: number;
      task_count: number;
      completed_tasks: number;
      failed_tasks: number;
      straggler_events: number;
      wall_ms: number | null;
      median_task_ms: number | null;
      average_task_ms: number | null;
      single_device_baseline_ms: number | null;
      note: string;
      created_at: string;
    }>(`/api/sessions/${sessionId}/benchmark/trials`, { method: "POST", ...master(token), body }),
  chaosExpireLease: (sessionId: string, token: string, taskId: string) =>
    request<{ ok: boolean; action: string; outcome: string; task_id: string | null; worker_id: string | null }>(
      `/api/sessions/${sessionId}/chaos/expire-lease`,
      { method: "POST", ...master(token), body: { task_id: taskId } },
    ),
  chaosSlowWorker: (sessionId: string, token: string, workerId: string) =>
    request<{ ok: boolean; action: string; outcome: string; task_id: string | null; worker_id: string | null }>(
      `/api/sessions/${sessionId}/chaos/slow-worker`,
      { method: "POST", ...master(token), body: { worker_id: workerId } },
    ),
  chaosSpeculate: (sessionId: string, token: string, taskId: string) =>
    request<{ ok: boolean; action: string; outcome: string; task_id: string | null; worker_id: string | null }>(
      `/api/sessions/${sessionId}/chaos/speculate`,
      { method: "POST", ...master(token), body: { task_id: taskId } },
    ),
  chaosInvalidResult: (sessionId: string, token: string, taskId: string) =>
    request<{ ok: boolean; action: string; outcome: string; task_id: string | null; worker_id: string | null }>(
      `/api/sessions/${sessionId}/chaos/invalid-result`,
      { method: "POST", ...master(token), body: { task_id: taskId } },
    ),
  invitation: (token: string) => request<JoinInfo>(`/api/invitations/${encodeURIComponent(token)}`),
  joinInfo: (sessionId: string, token: string) =>
    request<JoinInfo>(`/api/sessions/${sessionId}/join-info`, {
      token,
      tokenHeader: "X-Join-Token",
    }),
  join: (sessionId: string, body: Record<string, unknown>, userToken?: string) =>
    request<JoinResult>(`/api/sessions/${sessionId}/join`, { method: "POST", body, userToken }),
  heartbeat: (workerId: string, token: string) =>
    request<Heartbeat>(`/api/workers/${workerId}/heartbeat`, {
      method: "POST",
      token,
      tokenHeader: "X-Worker-Token",
    }),
  capabilities: (workerId: string, token: string, body: Record<string, unknown>) =>
    request<Worker>(`/api/workers/${workerId}/capabilities`, {
      method: "POST",
      token,
      tokenHeader: "X-Worker-Token",
      body,
    }),
  pause: (workerId: string, token: string) =>
    request<Worker>(`/api/workers/${workerId}/pause`, {
      method: "POST",
      token,
      tokenHeader: "X-Worker-Token",
    }),
  resume: (workerId: string, token: string) =>
    request<Worker>(`/api/workers/${workerId}/resume`, {
      method: "POST",
      token,
      tokenHeader: "X-Worker-Token",
    }),
  leave: (workerId: string, token: string) =>
    request<Worker>(`/api/workers/${workerId}/leave`, {
      method: "POST",
      token,
      tokenHeader: "X-Worker-Token",
    }),
  claim: (sessionId: string, workerId: string, token: string) =>
    workerRequest<{ task: ClaimedTask | null }>(`/api/sessions/${sessionId}/tasks/claim`, workerId, token),
  checkpoint: (task: ClaimedTask, workerId: string, token: string, step: number, sum: number) =>
    workerRequest<void>(`/api/tasks/${task.task_id}/checkpoint`, workerId, token, {
      body: { attempt_id: task.attempt_id, lease_token: task.lease_token, step, sum },
    }),
  progress: (task: ClaimedTask, workerId: string, token: string, fraction: number) =>
    workerRequest<{ ok: boolean; status: string }>(`/api/tasks/${task.task_id}/progress`, workerId, token, {
      body: { attempt_id: task.attempt_id, lease_token: task.lease_token, fraction },
    }),
  result: (task: ClaimedTask, workerId: string, token: string, value: number, elapsedMs: number, pixels?: Uint8Array) =>
    workerRequest<ResultAck>(`/api/tasks/${task.task_id}/result`, workerId, token, {
      body: {
        attempt_id: task.attempt_id,
        lease_token: task.lease_token,
        value,
        elapsed_ms: elapsedMs,
        ...(pixels ? { pixels: encodePixels(pixels) } : {}),
      },
    }),
  humanResult: (task: ClaimedTask, workerId: string, token: string, text: string, elapsedMs: number, notes?: string) =>
    workerRequest<ResultAck>(`/api/tasks/${task.task_id}/result`, workerId, token, {
      body: {
        attempt_id: task.attempt_id,
        lease_token: task.lease_token,
        text,
        elapsed_ms: elapsedMs,
        notes: notes ?? "",
      },
    }),
  saveDraft: (taskId: string, workerId: string, token: string, text: string) =>
    workerRequest<{ task_id: string; text: string; updated_at: string }>(`/api/tasks/${taskId}/draft`, workerId, token, {
      body: { text },
    }),
  loadDraft: (taskId: string, workerId: string, token: string) =>
    workerRequest<{ task_id: string; text: string; updated_at: string | null }>(`/api/tasks/${taskId}/draft`, workerId, token, {
      method: "GET",
    }),
  release: (task: ClaimedTask, workerId: string, token: string) =>
    workerRequest<{ ok: boolean }>(`/api/tasks/${task.task_id}/release`, workerId, token, {
      body: { attempt_id: task.attempt_id, lease_token: task.lease_token },
    }),
  submissions: (sessionId: string, token: string, status?: string) =>
    request<Submission[]>(
      `/api/sessions/${sessionId}/submissions${status ? `?status=${encodeURIComponent(status)}` : ""}`,
      master(token),
    ),
  submission: (submissionId: string, token: string) =>
    request<Submission>(`/api/submissions/${submissionId}`, master(token)),
  reviewSubmission: (submissionId: string, token: string, action: string, note: string, userToken?: string) =>
    request<Submission>(`/api/submissions/${submissionId}/review`, {
      method: "POST",
      ...master(token),
      userToken,
      body: { action, note },
    }),
  mySubmissions: (workerId: string, token: string) =>
    request<Submission[]>(`/api/workers/${workerId}/submissions`, { token, tokenHeader: "X-Worker-Token" }),
  ownerSummary: (sessionId: string, token: string) =>
    request<OwnerSummary>(`/api/sessions/${sessionId}/owner-summary`, master(token)),
  contributorSummary: (sessionId: string, userToken: string) =>
    request<ContributorSummary>(`/api/sessions/${sessionId}/contributor-summary`, { userToken }),
  assistant: (sessionId: string, token: string, question: string) =>
    request<AssistantReply>(`/api/sessions/${sessionId}/assistant`, {
      method: "POST",
      ...master(token),
      body: { question },
    }),
  notifications: (userToken: string) =>
    request<NotificationItem[]>("/api/accounts/notifications", { userToken }),
  readNotification: (notificationId: string, userToken: string) =>
    request<{ ok: boolean }>(`/api/accounts/notifications/${notificationId}/read`, {
      method: "POST",
      userToken,
    }),
};

export async function loadDashboard(sessionId: string, token: string): Promise<DashboardData> {
  const [session, workers, jobs, tasks, events, settings, config] = await Promise.all([
    api.session(sessionId, token),
    api.workers(sessionId, token),
    api.jobs(sessionId, token),
    api.tasks(sessionId, token),
    api.events(sessionId, token),
    api.settings(),
    api.config(),
  ]);
  return { session, workers, jobs, tasks, events, settings, config };
}
