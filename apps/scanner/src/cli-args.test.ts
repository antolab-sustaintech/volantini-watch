import { describe, expect, it } from "vitest";
import { parseCliArgs } from "./cli-args.js";

describe("parseCliArgs", () => {
  it("parses scan modes", () => {
    expect(parseCliArgs(["scan"])).toEqual({
      kind: "scan",
      dryRun: false,
      fixture: false,
      productFilter: null,
      summaryOnly: false,
    });
    expect(parseCliArgs(["scan", "--dry", "--fixture", "--product", "fusilli"])).toEqual({
      kind: "scan",
      dryRun: true,
      fixture: true,
      productFilter: "fusilli",
      summaryOnly: false,
    });
    expect(parseCliArgs(["scan", "--summary-only"])).toEqual({
      kind: "scan",
      dryRun: false,
      fixture: false,
      productFilter: null,
      summaryOnly: true,
    });
    expect(() => parseCliArgs(["scan", "--product"])).toThrow(/requires/);
  });

  it("parses database commands and rejects unknown arguments", () => {
    expect(parseCliArgs(["db:migrate"])).toEqual({ kind: "migrate" });
    expect(parseCliArgs(["db:import-cap", "caps.csv"])).toEqual({
      kind: "import-cap",
      path: "caps.csv",
    });
    expect(parseCliArgs(["telegram:set-webhook"])).toEqual({ kind: "set-webhook" });
    expect(() => parseCliArgs(["scan", "--live-unknown"])).toThrow(/Unknown scan/);
    expect(() => parseCliArgs([])).toThrow(/Usage/);
  });

  it("parses the reviewed source bootstrap", () => {
    expect(parseCliArgs(["source:configure", "https://source.invalid"])).toEqual({
      kind: "source-configure",
      url: "https://source.invalid",
      reviewed: false,
      displayName: null,
    });
    expect(parseCliArgs([
      "source:configure",
      "https://source.invalid",
      "--reviewed",
      "--name",
      "  Synthetic market  ",
    ])).toEqual({
      kind: "source-configure",
      url: "https://source.invalid",
      reviewed: true,
      displayName: "Synthetic market",
    });
    expect(() => parseCliArgs(["source:configure"])).toThrow(/requires the reviewed source URL/);
    expect(() => parseCliArgs(["source:configure", "https://source.invalid", "--name"]))
      .toThrow(/requires a non-empty supermarket name/);
  });
});
