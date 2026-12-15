import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Reviews } from "./Reviews";
import type { PanelProps } from "./props";

const submission = {
  id: "sub-aaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  session_id: "sess1",
  job_id: "job-bbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  job_name: "Hash batch",
  task_id: "task-cccccccccccccccccccccccccccc",
  attempt_id: "att-1",
  result_id: "res-1",
  worker_id: "worker-1",
  worker_name: "Bea",
  contributor_user_id: "user-1",
  contributor_email: "bea@example.com",
  work_mode: "automatic",
  kind: "hash_chain",
  review_status: "awaiting_owner_review",
  validation_valid: true,
  validation_reason: "",
  contributor_notes: "",
  owner_notes: "",
  result_value: 42,
  payload_preview: "payload-bytes",
  attempt_number: 1,
  task_start: 0,
  task_end: 1000,
  elapsed_ms: 12,
  checkpoint_step: 500,
  checkpoint_sum: 9,
  created_at: new Date().toISOString(),
  reviewed_at: null,
  history: [],
};

const otherTask = {
  ...submission,
  id: "sub-dddddddddddddddddddddddddddd",
  task_id: "task-eeeeeeeeeeeeeeeeeeeeeeeeeeee",
  result_id: "res-2",
  attempt_id: "att-2",
};

vi.mock("../api", () => ({
  api: {
    submissions: vi.fn(async () => [submission, otherTask]),
    ownerSummary: vi.fn(async () => ({
      projects: 1,
      published_jobs: 1,
      active_workers: 1,
      running_tasks: 0,
      completed_tasks: 2,
      awaiting_reviews: 2,
      approved_results: 0,
      failed_tasks: 0,
      revision_requested: 0,
    })),
    submission: vi.fn(async (id: string) => (id === submission.id ? submission : otherTask)),
    reviewSubmission: vi.fn(async () => ({ ...submission, review_status: "approved" })),
  },
}));

vi.mock("../storage", () => ({
  loadAccount: () => ({ token: "user-token" }),
}));

const panelProps = {
  data: { session: { id: "sess1", name: "Lab", status: "active" } },
  now: Date.now(),
  masterToken: "master",
  joinUrl: "",
  socketState: "open",
  reload: vi.fn(async () => undefined),
  setJoinUrl: vi.fn(),
  reportError: vi.fn(),
  onForget: vi.fn(),
} as unknown as PanelProps;

describe("Reviews", () => {
  afterEach(() => cleanup());

  it("keeps a compact empty state until a submission is selected", async () => {
    render(<Reviews {...panelProps} />);
    await waitFor(() => expect(screen.getByTestId("review-queue-list")).toBeTruthy());
    expect(screen.getByTestId("review-empty-state").textContent).toMatch(/Select a submission/i);
    expect(screen.getByTestId("reviews-layout").className).not.toMatch(/1\.1fr/);
  });

  it("shows full task id and contributor when selected", async () => {
    render(<Reviews {...panelProps} />);
    await waitFor(() => expect(screen.getAllByTestId("review-queue-card").length).toBe(2));
    fireEvent.click(screen.getAllByTestId("review-queue-card")[0]);
    await waitFor(() => expect(screen.getByTestId("full-task-id").textContent).toBe(submission.task_id));
    expect(screen.getByTestId("contributor-name").textContent).toBe("Bea");
    expect(screen.getByTestId("contributor-account").textContent).toMatch(/bea@example.com/);
    expect(screen.getByTestId("submission-detail")).toBeTruthy();
  });

  it("keeps distinct task ids as separate cards", async () => {
    render(<Reviews {...panelProps} />);
    await waitFor(() => expect(screen.getAllByTestId("review-queue-card").length).toBe(2));
    const cards = screen.getAllByTestId("review-queue-card");
    expect(cards[0].getAttribute("data-task-id")).toBe(submission.task_id);
    expect(cards[1].getAttribute("data-task-id")).toBe(otherTask.task_id);
    expect(cards[0].getAttribute("data-task-id")).not.toBe(cards[1].getAttribute("data-task-id"));
  });
});
