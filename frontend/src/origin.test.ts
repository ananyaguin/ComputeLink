import { describe, expect, it } from "vitest";
import { backendOrigin, linkHost, shareHost, shareJoinUrl } from "./origin";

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

describe("linkHost", () => {
  it("turns a private address into a hostname", () => {
    expect(linkHost("192.168.1.9")).toBe("192.168.1.9.nip.io");
    expect(linkHost("10.0.0.4")).toBe("10.0.0.4.nip.io");
    expect(linkHost("172.16.0.2")).toBe("172.16.0.2.nip.io");
    expect(linkHost("8.8.8.8")).toBe("8.8.8.8");
    expect(linkHost("localhost")).toBe("localhost");
  });
});

describe("shareJoinUrl", () => {
  it("copies an absolute http URL on a hostname chats can link", () => {
    const link = shareJoinUrl("http://127.0.0.1:5173/join/abc", "192.168.1.9");
    expect(link.startsWith("http://")).toBe(true);
    expect(/\s|…|\.{3}/.test(link)).toBe(false);
    const parsed = new URL(link);
    expect(parsed.hostname).toBe("192.168.1.9.nip.io");
    expect(parsed.pathname).toBe("/join/abc");
    expect(parsed.search).toBe("");
    expect(parsed.port).toBe(window.location.port);
    expect(link).not.toContain("token=");
  });
});

describe("backendOrigin", () => {
  it("targets the page host backend port by default", () => {
    expect(backendOrigin()).toMatch(/:8080$/);
  });
});
