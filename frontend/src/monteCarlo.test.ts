import { describe, expect, it } from "vitest";
import { monteCarloHits } from "./monteCarlo";

describe("monteCarloHits", () => {
  it("is deterministic for a fixed seed", () => {
    expect(monteCarloHits(0, 1000, 42)).toBe(monteCarloHits(0, 1000, 42));
  });

  it("resumes from a mid-range accumulator without changing the final hit count", () => {
    const full = monteCarloHits(0, 500, 7);
    const midStep = 200;
    const mid = monteCarloHits(0, midStep, 7);
    expect(monteCarloHits(0, 500, 7, midStep, mid)).toBe(full);
  });
});
