import { describe, expect, it } from "vitest";
import { normalizeSourceOrigin } from "./source-config.js";

describe("normalizeSourceOrigin", () => {
  it("accepts a plain https origin and drops a trailing slash", () => {
    expect(normalizeSourceOrigin("https://source.invalid/")).toBe("https://source.invalid");
    expect(normalizeSourceOrigin("  https://source.invalid  ")).toBe("https://source.invalid");
  });

  it.each([
    ["http origin", "http://source.invalid"],
    ["credentials", "https://user:secret@source.invalid"],
    ["path", "https://source.invalid/it-it"],
    ["query", "https://source.invalid?x=1"],
    ["fragment", "https://source.invalid#top"],
    ["empty value", "   "],
  ])("rejects %s", (_label, value) => {
    expect(() => normalizeSourceOrigin(value)).toThrow();
  });
});
