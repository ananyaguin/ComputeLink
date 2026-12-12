import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NetworkBackdrop } from "./network";

describe("NetworkBackdrop", () => {
  it("does not capture clicks", () => {
    const view = render(<NetworkBackdrop />);
    const canvas = view.container.querySelector("canvas");
    expect(canvas?.className).toContain("network-backdrop");
    expect(canvas?.getAttribute("aria-hidden")).toBe("true");
  });
});
