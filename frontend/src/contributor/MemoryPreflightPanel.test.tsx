import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { DeviceInfo } from "../device";
import type { Offer } from "../types";
import { MemoryPreflightPanel } from "./MemoryPreflightPanel";

const device: DeviceInfo = {
  hardware_concurrency: 8,
  device_memory_gb: 16,
  user_agent: "test",
  browser: "Chrome",
  device_type: "desktop",
  gpu_available: false,
  gpu_adapter: null,
  js_heap_mb: 420,
  js_heap_limit_mb: 4096,
  memory_source: "deviceMemory+performance.memory",
  logical_processors_note: "note",
};

const offer = {
  job_id: "job-1",
  project_name: "Study",
  job_name: "Range scan",
  category: "mathematical",
  category_label: "Mathematical",
  kind: "hash_chain",
  explanation: "",
  purpose: "",
  calculates: "",
  input_note: "",
  output_note: "",
  privacy: "",
  requirements_note: "",
  checkpoint_note: "",
  min_cores: 2,
  min_memory_gb: null,
  gpu: false,
  eligible: true,
  eligibility: "Eligible",
  accepted: false,
  contributing: false,
  contribution_limit: 1,
  task_count: 1,
  completed_tasks: 0,
  status: "queued",
  assessment: null,
} as Offer;

describe("MemoryPreflightPanel", () => {
  afterEach(() => cleanup());

  it("shows device RAM, heap, task estimate, and suitability", () => {
    render(<MemoryPreflightPanel device={device} offer={offer} />);
    const panel = screen.getByTestId("memory-preflight");
    expect(panel.textContent).toMatch(/16 GB \(approx\.\)/);
    expect(panel.textContent).toMatch(/420 MB/);
    expect(within(panel).getByTestId("task-memory-estimate").textContent).toMatch(/32 MB/);
    expect(within(panel).getByTestId("memory-compatibility").textContent).toMatch(/Suitable/);
    expect(screen.queryByText(/^Unavailable$/)).toBeNull();
  });

  it("labels unsupported browsers without a generic Unavailable zero", () => {
    render(
      <MemoryPreflightPanel
        device={{
          ...device,
          device_memory_gb: null,
          js_heap_mb: null,
          js_heap_limit_mb: null,
          memory_source: "unavailable",
        }}
        offer={offer}
      />,
    );
    const panel = screen.getByTestId("memory-preflight");
    expect(within(panel).getAllByText(/Not exposed by this browser/).length).toBeGreaterThan(0);
    expect(within(panel).getByTestId("memory-compatibility").textContent).toMatch(/Unknown/);
    expect(screen.queryByText(/^Unavailable$/)).toBeNull();
  });

  it("warns when the estimated budget is far below the task estimate", () => {
    render(
      <MemoryPreflightPanel
        device={{
          ...device,
          device_memory_gb: 1,
          js_heap_mb: 900,
          js_heap_limit_mb: 1024,
          memory_source: "deviceMemory+performance.memory",
        }}
        offer={{ ...offer, kind: "video_processing", min_memory_gb: 2 }}
      />,
    );
    const panel = screen.getByTestId("memory-preflight");
    expect(within(panel).getByTestId("memory-compatibility").textContent).toMatch(/Insufficient/);
    expect(within(panel).getByTestId("memory-warning")).toBeTruthy();
  });
});
