import { describe, expect, it } from "vitest";
import type { DeviceInfo } from "./device";
import {
  buildMemoryPreflight,
  estimateTaskBudgetMb,
  estimateTaskMemoryMb,
  memoryCompatibility,
} from "./memoryPreflight";
import type { Offer } from "./types";

const baseDevice: DeviceInfo = {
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
  job_id: "j1",
  project_name: "P",
  job_name: "Job",
  category: "math",
  category_label: "Math",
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

describe("memoryPreflight", () => {
  it("uses job min_memory_gb as a requirement when present", () => {
    const estimate = estimateTaskMemoryMb({ ...offer, min_memory_gb: 2 });
    expect(estimate.estimatedMb).toBe(2048);
    expect(estimate.confidence).toBe("job_requirement");
  });

  it("estimates hash_chain without inventing exact free RAM", () => {
    const estimate = estimateTaskMemoryMb(offer);
    expect(estimate.estimatedMb).toBe(32);
    expect(estimate.confidence).toBe("workload_estimate");
  });

  it("marks unknown workloads explicitly", () => {
    const estimate = estimateTaskMemoryMb({ ...offer, kind: "future_kind" });
    expect(estimate.estimatedMb).toBeNull();
    expect(estimate.confidence).toBe("unknown");
  });

  it("prefers heap headroom for task budget when performance.memory exists", () => {
    const budget = estimateTaskBudgetMb(baseDevice);
    expect(budget.estimatedMb).toBe(Math.round(4096 - 420));
    expect(budget.method).toMatch(/heap headroom/i);
  });

  it("falls back to a conservative deviceMemory share when heap is missing", () => {
    const budget = estimateTaskBudgetMb({
      ...baseDevice,
      js_heap_mb: null,
      js_heap_limit_mb: null,
      memory_source: "deviceMemory",
    });
    expect(budget.estimatedMb).toBe(Math.round(16 * 1024 * 0.125));
    expect(budget.method).toMatch(/deviceMemory/i);
  });

  it("reports not exposed when neither API is available", () => {
    const budget = estimateTaskBudgetMb({
      ...baseDevice,
      device_memory_gb: null,
      js_heap_mb: null,
      js_heap_limit_mb: null,
      memory_source: "unavailable",
    });
    expect(budget.estimatedMb).toBeNull();
    expect(budget.method).toMatch(/not exposed/i);
  });

  it("classifies suitable, caution, and insufficient estimates", () => {
    expect(memoryCompatibility({ estimatedMb: 100, confidence: "workload_estimate", detail: "" }, { estimatedMb: 500, method: "" })).toBe(
      "suitable",
    );
    expect(memoryCompatibility({ estimatedMb: 400, confidence: "workload_estimate", detail: "" }, { estimatedMb: 450, method: "" })).toBe(
      "caution",
    );
    expect(memoryCompatibility({ estimatedMb: 800, confidence: "workload_estimate", detail: "" }, { estimatedMb: 300, method: "" })).toBe(
      "insufficient",
    );
    expect(memoryCompatibility({ estimatedMb: null, confidence: "unknown", detail: "" }, { estimatedMb: 300, method: "" })).toBe(
      "unknown",
    );
  });

  it("builds a full preflight without claiming OS free RAM", () => {
    const preflight = buildMemoryPreflight(baseDevice, offer);
    expect(preflight.compatibility).toBe("suitable");
    expect(preflight.deviceMemoryGb).toBe(16);
    expect(preflight.jsHeapUsedMb).toBe(420);
    expect(preflight.jsHeapLimitMb).toBe(4096);
    expect(preflight.warning).toBeNull();
  });
});
