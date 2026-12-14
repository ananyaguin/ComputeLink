import { describe, expect, it } from "vitest";
import { foldBytes, processTile } from "./imageOps";

describe("imageOps", () => {
  it("processes a grayscale tile deterministically", () => {
    const width = 16;
    const height = 12;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4] = (i * 3) & 255;
      rgba[i * 4 + 1] = (i * 5) & 255;
      rgba[i * 4 + 2] = (i * 7) & 255;
      rgba[i * 4 + 3] = 255;
    }
    const a = processTile(rgba, width, height, 0, 0, 8, 6, 0, "grayscale");
    const b = processTile(rgba, width, height, 0, 0, 8, 6, 0, "grayscale");
    expect(a.length).toBe(48);
    expect(foldBytes(a)).toBe(foldBytes(b));
  });
});
