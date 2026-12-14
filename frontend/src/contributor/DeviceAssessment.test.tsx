import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DeviceAssessmentPanel } from "./DeviceAssessment";
import type { DeviceInfo } from "../device";
import type { Offer } from "../types";

const device: DeviceInfo = {
  hardware_concurrency: 8,
  device_memory_gb: 8,
  user_agent: "test",
  browser: "Chrome",
  device_type: "desktop",
  gpu_available: true,
  gpu_adapter: "vendor arch",
  js_heap_mb: 42,
  memory_source: "deviceMemory",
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
  requirements_note: "4 logical processors",
  checkpoint_note: "",
  min_cores: 4,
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
  assessment: {
    suitable: true,
    summary: "Good fit for this math job.",
    resource_note: "CPU-bound workload.",
    recommended_task_size: "medium",
    duration_note: "short",
    warning: "",
    source: "ai",
  },
} as Offer;

describe("DeviceAssessmentPanel", () => {
  it("highlights CPU, memory, GPU, and browser values without inventing free RAM", () => {
    render(
      <DeviceAssessmentPanel
        device={device}
        benchmarkMs={12}
        connection="Connected"
        online
        offer={offer}
      />,
    );
    expect(screen.getAllByText("8").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/logical processors/i)).toBeTruthy();
    expect(screen.getByText(/GB approximate/i)).toBeTruthy();
    expect(screen.getByText(/not free system RAM/i)).toBeTruthy();
    expect(screen.getByText("WebGPU")).toBeTruthy();
    expect(screen.getByText(/Adapter · vendor arch/i)).toBeTruthy();
    expect(screen.getByTestId("ai-device-assessment").textContent).toMatch(/Suitable/);
    expect(screen.getByTestId("ai-device-assessment").textContent).toMatch(/ai/);
  });

  it("shows honest unavailable memory when the browser omits deviceMemory", () => {
    render(
      <DeviceAssessmentPanel
        device={{ ...device, device_memory_gb: null, memory_source: "unavailable", js_heap_mb: null }}
        benchmarkMs={null}
        connection="Connecting"
        online
      />,
    );
    expect(screen.getAllByText("Not available").length).toBeGreaterThan(0);
    expect(screen.getByText(/does not expose device memory/i)).toBeTruthy();
    expect(screen.getByText("Not measured")).toBeTruthy();
  });
});
