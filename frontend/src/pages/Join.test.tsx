import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import { Join } from "./Join";

vi.mock("../socket", () => ({
  openSocket: vi.fn(() => () => undefined),
}));

vi.mock("../offline", () => ({
  drainResults: vi.fn(async () => 0),
  queueResult: vi.fn(async () => undefined),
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
      pause: vi.fn(async () => undefined),
      resume: vi.fn(async () => undefined),
      leave: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
      progress: vi.fn(async () => undefined),
      logout: vi.fn(async () => undefined),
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
    expect(screen.getByText(/Your browser performs the assigned work locally/)).toBeTruthy();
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
    expect(await screen.findByText(/Session is created/)).toBeTruthy();
    expect(api.join).toHaveBeenCalledWith(
      "abc123def456abc123def456abc123de",
      expect.objectContaining({ token: "invite-token", consent: true, contribution_limit: 1 }),
      "user-token",
    );
    expect(screen.getByRole("heading", { name: "Lab session" })).toBeTruthy();
    expect(screen.getByText("Waiting for a task.")).toBeTruthy();
  });
});
