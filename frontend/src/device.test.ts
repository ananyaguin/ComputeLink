import { describe, expect, it } from "vitest";
import { readDevice } from "./device";

describe("device assessment", () => {
  it("reports logical processors as a browser hint and labels memory honestly", () => {
    const device = readDevice();
    expect(device.logical_processors_note).toContain("logical processors");
    expect(["deviceMemory", "performance.memory", "unavailable"]).toContain(device.memory_source);
    expect(typeof device.gpu_available).toBe("boolean");
  });
});
