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
      sourceId: null,
    });
    expect(parseCliArgs(["scan", "--dry", "--fixture", "--product", "fusilli"])).toEqual({
      kind: "scan",
      dryRun: true,
      fixture: true,
      productFilter: "fusilli",
      summaryOnly: false,
      sourceId: null,
    });
    expect(parseCliArgs(["scan", "--summary-only", "--source", "structured-json"])).toEqual({
      kind: "scan",
      dryRun: false,
      fixture: false,
      productFilter: null,
      summaryOnly: true,
      sourceId: "structured-json",
    });
    expect(() => parseCliArgs(["scan", "--product"])).toThrow(/requires/);
    expect(() => parseCliArgs(["scan", "--source", "Bad Id"])).toThrow(/source id/);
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
      sourceId: null,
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
      sourceId: null,
      url: "https://source.invalid",
      reviewed: true,
      displayName: "Synthetic market",
    });
    expect(parseCliArgs([
      "source:configure",
      "example-chain",
      "https://source.invalid",
      "--reviewed",
    ])).toEqual({
      kind: "source-configure",
      sourceId: "example-chain",
      url: "https://source.invalid",
      reviewed: true,
      displayName: null,
    });
    expect(parseCliArgs(["source:configure", "https://source.invalid", "--source", "example-chain"]))
      .toMatchObject({ kind: "source-configure", sourceId: "example-chain" });
    expect(() => parseCliArgs(["source:configure"])).toThrow(/requires the reviewed source URL/);
    expect(() => parseCliArgs(["source:configure", "https://source.invalid", "--name"]))
      .toThrow(/requires a non-empty supermarket name/);
  });

  it("parses source inspection and enable/disable commands", () => {
    expect(parseCliArgs(["source:list"])).toEqual({ kind: "source-list", sourceId: null });
    expect(parseCliArgs(["source:list", "structured-json"])).toEqual({
      kind: "source-list",
      sourceId: "structured-json",
    });
    expect(parseCliArgs(["source:enable", "structured-json"])).toEqual({
      kind: "source-enable",
      sourceId: "structured-json",
    });
    expect(parseCliArgs(["source:disable", "structured-json"])).toEqual({
      kind: "source-disable",
      sourceId: "structured-json",
    });
    expect(() => parseCliArgs(["source:enable"])).toThrow(/requires exactly one/);
  });
});
