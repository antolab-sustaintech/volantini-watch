import { describe, expect, it } from "vitest";
import { parseCapCsv } from "./cap-import.js";

describe("parseCapCsv", () => {
  it("parses validated CAP centroids", () => {
    expect(parseCapCsv("cap,lat,lon\n00000,45.0,9.0\n")).toEqual([
      { cap: "00000", lat: 45, lon: 9 },
    ]);
  });

  it("rejects malformed rows and invalid CAPs", () => {
    expect(() => parseCapCsv("cap,lat,lon\nABC,45,9\n")).toThrow();
    expect(() => parseCapCsv("cap,lat,lon\n00000;45;9\n")).toThrow();
    expect(() => parseCapCsv("lat,lon,cap\n45,9,00000\n")).toThrow();
  });
});
