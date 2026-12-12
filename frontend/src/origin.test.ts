import { describe, expect, it } from "vitest";
import { shareHost, shareJoinUrl } from "./origin";

describe("shareHost", () => {
  it("keeps the page host when that host is already on the LAN", () => {
    expect(shareHost("192.168.1.9", "127.0.0.1")).toBe("192.168.1.9");
  });

  it("replaces localhost with the detected LAN address", () => {
    expect(shareHost("localhost", "192.168.1.9")).toBe("192.168.1.9");
    expect(shareHost("127.0.0.1", "192.168.1.9")).toBe("192.168.1.9");
  });

  it("stays on localhost when no LAN address is known", () => {
    expect(shareHost("localhost", "127.0.0.1")).toBe("localhost");
  });
});

describe("shareJoinUrl", () => {
  it("uses the port of this page", () => {
    const link = shareJoinUrl("http://127.0.0.1:5173/join/abc", "192.168.1.9");
    const parsed = new URL(link);
    expect(parsed.port).toBe(window.location.port);
    expect(parsed.pathname).toBe("/join/abc");
    expect(parsed.hostname === "192.168.1.9" || parsed.hostname === window.location.hostname).toBe(true);
  });
});
