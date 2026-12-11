import { describe, expect, it } from "vitest";
import { resolveUserPath } from "./repo-root.js";

describe("resolveUserPath", () => {
  it("resolves a relative path against the invoking directory", () => {
    expect(resolveUserPath(".tmp/cap/cap-lat-lon.csv", "/repo")).toBe(
      "/repo/.tmp/cap/cap-lat-lon.csv",
    );
  });

  it("keeps absolute paths untouched", () => {
    expect(resolveUserPath("/data/cap.csv", "/repo")).toBe("/data/cap.csv");
  });

  it("defaults to INIT_CWD so pnpm exec does not resolve inside the package", () => {
    const previous = process.env.INIT_CWD;
    process.env.INIT_CWD = "/invoked/from";
    try {
      expect(resolveUserPath("cap.csv")).toBe("/invoked/from/cap.csv");
    } finally {
      if (previous === undefined) delete process.env.INIT_CWD;
      else process.env.INIT_CWD = previous;
    }
  });
});
