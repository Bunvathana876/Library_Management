import { afterEach, expect, it, vi } from "vitest";
import { memberAppUrl } from "../src/memberAppUrl";

afterEach(() => vi.unstubAllEnvs());

it.each([undefined, "http://members.example.test", "https://localhost",
  "https://reader.localhost.", "https://127.1", "https://[::1]",
  "/members/", "https://user@members.example.test", "https://members.example.test/?x",
  "https://members.example.test/#books"])("rejects unsafe production URL %s", (url) => {
  expect(() => memberAppUrl(url, true)).toThrow();
});

it("defaults to localhost in development", () => {
  expect(memberAppUrl(undefined, false).href).toBe("http://localhost:3000/");
});

it("preserves the configured member path in each public handoff", async () => {
  vi.stubEnv("VITE_MEMBER_APP_URL", "https://members.example.test/reader/");
  const links = await import("../src/MemberLinks");
  expect(links.catalogUrl).toBe("https://members.example.test/reader/#books");
  expect(links.loginUrl).toBe("https://members.example.test/reader/?auth=login#bookshelf");
  expect(links.joinUrl).toBe("https://members.example.test/reader/?auth=register#bookshelf");
  expect(links.suggestBookUrl(" A & B ")).toBe("https://members.example.test/reader/?suggest=A+%26+B#books");
});
