import { describe, expect, it } from "vitest";
import { scanExitCode, scanHealth } from "./scan-health.js";

describe("scan health", () => {
  it("reports a clean scan as ok", () => {
    expect(scanHealth({ fatalReasons: [], errors: [], rejected: 0 })).toBe("ok");
    expect(scanExitCode("ok")).toBe(0);
  });

  it("keeps tolerated item or store failures visible as partial", () => {
    expect(scanHealth({ fatalReasons: [], errors: ["Store AAA failed"], rejected: 0 })).toBe("partial");
    expect(scanHealth({ fatalReasons: [], errors: [], rejected: 2 })).toBe("partial");
    expect(scanExitCode("partial")).toBe(0);
  });

  it("fails when core collection, matching, or delivery work did not complete", () => {
    expect(scanHealth({ fatalReasons: ["No stores were scanned"], errors: [], rejected: 0 })).toBe("failed");
    expect(scanExitCode("failed")).toBe(1);
  });
});
