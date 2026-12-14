import { describe, expect, it } from "vitest";
import { foldBytes, renderTile, shade } from "./render3d";

describe("render3d", () => {
  it("renders a deterministic tile", () => {
    const a = renderTile(0, 2, 2, 32, 24, 1, "default");
    const b = renderTile(0, 2, 2, 32, 24, 1, "default");
    expect(a.length).toBe(16 * 12);
    expect(foldBytes(a)).toBe(foldBytes(b));
    expect(shade(0.5, 0.5, "default")).toBeGreaterThanOrEqual(0);
  });
});
