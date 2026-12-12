import { describe, expect, it } from "vitest";
import { shouldDropQueuedResult } from "./offline";

describe("offline result queue", () => {
  it("drops a result the coordinator already settled", () => {
    expect(shouldDropQueuedResult(409)).toBe(true);
    expect(shouldDropQueuedResult(401)).toBe(true);
    expect(shouldDropQueuedResult(0)).toBe(false);
  });
});