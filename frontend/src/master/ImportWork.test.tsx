import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportWork } from "./ImportWork";
import type { PanelProps } from "./props";

vi.mock("../api", () => ({
  api: {
    listImports: vi.fn(async () => []),
    uploadImportPackage: vi.fn(),
    confirmImport: vi.fn(),
  },
}));

describe("ImportWork", () => {
  it("shows the import explanation and upload control", async () => {
    const props = {
      data: {
        session: { id: "s1", name: "Lab", status: "active", connected_workers: 0 },
      },
      masterToken: "token",
      now: "2026-01-01T00:00:00Z",
      joinUrl: "",
      socketState: "open",
      reload: vi.fn(),
      setJoinUrl: vi.fn(),
      reportError: vi.fn(),
      onForget: vi.fn(),
    } as unknown as PanelProps;
    render(<ImportWork {...props} />);
    expect(await screen.findByText(/Import Work/i)).toBeTruthy();
    expect(screen.getByText(/Already started a project/i)).toBeTruthy();
    expect(screen.getByText(/Upload package/i)).toBeTruthy();
  });
});
