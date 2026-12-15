export type TaskStatus =
  | "PENDING"
  | "ASSIGNED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "REQUEUED";

export type SessionStatus = "created" | "active" | "paused" | "completed" | "stopped";
export type WorkerStatus = "online" | "paused" | "offline" | "left";
export type JobStatus = "draft" | "queued" | "running" | "completed" | "needs_attention" | "cancelled";

export type Session = {
  id: string;
  name: string;
  description: string;
  status: SessionStatus;
  created_at: string;
  started_at: string | null;
  stopped_at: string | null;
  join_token_expires_at: string;
  connected_workers: number;
  available_workers: number;
  paused_workers: number;
  offline_workers: number;
  left_workers: number;
  job_count: number;
  task_counts: Record<TaskStatus, number>;
};

export type Worker = {
  id: string;
  session_id: string;
  display_name: string;
  status: WorkerStatus;
  socket_connected: boolean;
  paused: boolean;
  missed_heartbeats: number;
  last_seen_at: string;
  joined_at: string;
  left_at: string | null;
  browser: string;
  device_type: string;
  user_agent: string;
  hardware_concurrency: number | null;
  device_memory_gb: number | null;
  benchmark_ms: number | null;
  last_task_ms: number | null;
  gpu_available: boolean;
};

export type JobParams = {
  width: number;
  height: number;
  max_iter?: number;
  cols?: number;
  rows?: number;
  zoom?: number;
  quality?: string;
  samples?: number;
  scene?: string;
  operation?: string;
  overlap?: number;
  asset_id?: string;
  frame_count?: number;
  fps?: number;
  frames_per_task?: number;
  target_width?: number;
  target_height?: number;
};

export type ImageTile = {
  index: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: string;
  worker_id: string | null;
};

export type Assembled =
  | { kind: "hash_chain" | "sum_squares"; chunks: { start: number; end: number; value: number }[] }
  | {
      kind: "monte_carlo_pi";
      chunks: { start: number; end: number; value: number }[];
      hits?: number;
      samples?: number;
      pi_estimate?: number;
    }
  | { kind: "mandelbrot"; width: number; height: number; max_iter: number; zoom?: number; cols?: number; rows?: number }
  | { kind: "render_3d"; width: number; height: number; samples?: number; scene?: string; cols?: number; rows?: number }
  | { kind: "image_processing"; width: number; height: number; operation?: string; asset_id?: string; cols?: number; rows?: number }
  | {
      kind: "video_processing";
      operation?: string;
      asset_id?: string;
      frame_count?: number;
      fps?: number;
      target_width?: number;
      target_height?: number;
      validation?: string;
      validation_note?: string;
      segments?: { start: number; end: number; value: number; worker_id?: string | null; pixels?: string | null }[];
    };

export type Job = {
  id: string;
  session_id: string;
  name: string;
  kind: string;
  status: JobStatus;
  total_units: number;
  chunk_size: number;
  seed: number;
  params: JobParams | null;
  task_count: number;
  completed_tasks: number;
  failed_tasks: number;
  created_at: string;
  completed_at: string | null;
  assembled: Assembled | null;
  project_id?: string | null;
  project_name?: string | null;
  category?: string;
  summary?: string;
  published?: boolean;
  paused?: boolean;
  workload_version?: string;
  requirements?: { min_cores?: number; min_memory_gb?: number; gpu?: boolean; estimate?: string } | null;
  work_mode?: string;
  imported_completed_units?: number;
  require_owner_verification?: boolean;
  official_verified_units?: number;
  awaiting_verification_units?: number;
  remaining_distributed_units?: number;
};

export type ImportPreview = {
  package_id: string;
  name: string;
  workload: string;
  format_version: number;
  total_units: number;
  previously_completed: number;
  remaining: number;
  validation_ok: boolean;
  validation_message: string;
  can_continue_automatically: boolean;
  uploaded_files: string[];
  config: Record<string, unknown>;
  status: string;
};

export type ImportConfirm = {
  package_id: string;
  job_id: string;
  status: string;
  message: string;
};

export type JobProgressBreakdown = {
  job_id: string;
  imported_completed: number;
  newly_distributed: number;
  in_progress: number;
  submitted_awaiting_verification: number;
  owner_accepted: number;
  rejected_or_failed: number;
  remaining: number;
};

export type Attempt = {
  id: string;
  worker_id: string;
  attempt_number: number;
  status: string;
  started_at: string;
  finished_at: string | null;
  result_valid: boolean | null;
  result_value: number | null;
  elapsed_ms: number | null;
  reason: string | null;
};

export type Task = {
  id: string;
  job_id: string;
  status: TaskStatus;
  assigned_worker_id: string | null;
  attempt_number: number;
  lease_expires_at: string | null;
  start_unit: number;
  end_unit: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  result_id: string | null;
  attempts: Attempt[];
  checkpoint_step: number | null;
  checkpoint_sum: number | null;
};

export type EventLog = {
  id: number;
  level: string;
  kind: string;
  message: string;
  created_at: string;
};

export type Settings = {
  heartbeat_interval_s: number;
  heartbeat_timeout_s: number;
  lease_s: number;
  join_token_ttl_hours: number;
  max_chunk: number;
  max_tasks_per_job: number;
  benchmark_iters: number;
  max_inflight: number;
  scheduler_mode?: string | null;
};

export type Config = {
  lan_ip: string;
  frontend_port: number;
  backend_port: number;
  note: string;
  scheduler?: string;
};

export type CreatedSession = {
  session: Session;
  master_token: string;
  join_url: string;
  lan_ip: string;
  join_token_expires_at: string;
};

export type JoinInfo = {
  session_id: string;
  name: string;
  description: string;
  status: SessionStatus;
  work_description: string;
  consent: string;
  connected_workers: number;
  join_token_expires_at: string;
};

export type MemberSession = {
  id: string;
  name: string;
  description: string;
  status: SessionStatus;
  role: "OWNER" | "CONTRIBUTOR";
  participants: number;
  online: number;
  offline: number;
  jobs: number;
  pending_tasks: number;
  running_tasks: number;
  completed_tasks: number;
  failed_tasks: number;
};

export type Participant = {
  user_id: string;
  email: string;
  display_name: string;
  role: "OWNER" | "CONTRIBUTOR";
  worker_id: string | null;
  consented_at: string | null;
  removed_at: string | null;
};

export type MembershipState = "none" | "active" | "left" | "removed";

export type Membership = {
  session_id: string;
  name: string;
  session_status: SessionStatus;
  membership: MembershipState;
  worker_id: string | null;
  display_name: string | null;
  paused: boolean;
  heartbeat_interval_s: number;
  benchmark_iters: number;
  benchmark_ms: number | null;
  completed_tasks: number;
};

export type JoinResult = {
  worker_id: string;
  worker_token: string;
  display_name: string;
  session_status: SessionStatus;
  heartbeat_interval_s: number;
  benchmark_iters: number;
};

export type ClaimedTask = {
  task_id: string;
  job_id: string;
  attempt_id: string;
  attempt_number: number;
  lease_token: string;
  lease_expires_at: string;
  kind: string;
  start: number;
  end: number;
  seed: number;
  width?: number;
  height?: number;
  max_iter?: number;
  cols?: number;
  rows?: number;
  tile?: number;
  zoom?: number;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  checkpoint_step?: number;
  checkpoint_sum?: number;
  work_mode?: string;
  input_text?: string | null;
  operation?: string;
  asset_id?: string;
  overlap?: number;
  samples?: number;
  scene?: string;
  fps?: number;
};

export type Heartbeat = {
  ok: boolean;
  status: WorkerStatus;
  missed_heartbeats: number;
  heartbeat_interval_s: number;
  session_status: SessionStatus;
  server_time: string;
  max_inflight: number;
  completed_tasks: number;
};

export type ResultAck = {
  valid: boolean;
  status: string;
  task_id: string;
  reason: string;
};

export type Assessment = {
  suitable: boolean;
  summary: string;
  resource_note: string;
  recommended_task_size: string;
  duration_note: string;
  warning: string;
  source: string;
};

export type Offer = {
  job_id: string;
  project_name: string;
  job_name: string;
  category: string;
  category_label: string;
  kind: string;
  work_mode?: string;
  explanation: string;
  purpose: string;
  calculates: string;
  input_note: string;
  output_note: string;
  privacy: string;
  requirements_note: string;
  checkpoint_note: string;
  min_cores: number;
  min_memory_gb: number | null;
  gpu: boolean;
  eligible: boolean;
  eligibility: string;
  accepted: boolean;
  contributing: boolean;
  contribution_limit: number;
  task_count: number;
  completed_tasks: number;
  status: string;
  assessment?: Assessment | null;
};

export type WorkItem = {
  task_id: string;
  job_id: string;
  job_name: string;
  kind: string;
  work_mode?: string;
  status: string;
  review_status?: string | null;
  start: number;
  end: number;
  attempt_number: number;
  started_at: string;
  finished_at: string | null;
  result_valid: boolean | null;
  input_preview?: string | null;
};

export type WorkloadInfo = {
  id: string;
  version: string;
  category: string;
  category_label: string;
  name: string;
  description: string;
  work_mode?: string;
  executable: boolean;
  checkpoint: boolean;
  gpu: boolean;
  min_cores: number;
  fields: string[];
  unavailable_reason: string;
};

export type Submission = {
  id: string;
  session_id: string;
  job_id: string;
  job_name: string;
  task_id: string;
  attempt_id: string;
  result_id: string;
  worker_id: string;
  worker_name: string;
  contributor_user_id?: string | null;
  contributor_email?: string | null;
  work_mode: string;
  kind: string;
  review_status: string;
  validation_valid: boolean;
  validation_reason: string;
  contributor_notes: string;
  owner_notes: string;
  result_value: number | null;
  payload_preview: string;
  attempt_number?: number | null;
  task_start?: number | null;
  task_end?: number | null;
  elapsed_ms?: number | null;
  checkpoint_step?: number | null;
  checkpoint_sum?: number | null;
  created_at: string;
  reviewed_at: string | null;
  history: { id: string; action: string; note: string; actor_user_id: string | null; created_at: string }[];
};

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  session_id: string | null;
  created_at: string;
  read: boolean;
};

export type ContributorSummary = {
  display_name: string;
  email: string;
  available_jobs: number;
  active_contributions: number;
  completed_tasks: number;
  pending_reviews: number;
  approved_submissions: number;
  rejected_submissions: number;
  device_status: string;
};

export type OwnerSummary = {
  projects: number;
  published_jobs: number;
  active_workers: number;
  running_tasks: number;
  completed_tasks: number;
  awaiting_reviews: number;
  approved_results: number;
  failed_tasks: number;
  revision_requested: number;
};

export type AssistantReply = {
  answer: string;
  mode: string;
  evidence: string[];
};

export type ProjectInfo = {
  id: string;
  session_id: string;
  name: string;
  description: string;
  created_at: string;
};

export type RecoverAck = {
  workers_marked_offline: number;
  tasks_requeued: number;
};

export type DashboardData = {
  session: Session;
  workers: Worker[];
  jobs: Job[];
  tasks: Task[];
  events: EventLog[];
  settings: Settings;
  config: Config;
};
