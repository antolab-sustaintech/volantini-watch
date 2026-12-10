import { describe, expect, it } from "vitest";
import { defaultWatchOptions } from "@volantini-watch/db";
import { parseWatchCommand, parseWatchOptions } from "./watch-command.js";

const watchId = "018f32b4-77f2-7d4a-b3f0-cde91c3256ab";

describe("watch command parsing", () => {
  it("parses structured exact watches and all options", () => {
    const result = parseWatchCommand(
      "exact Categoria | Marca | Linea | Variante | eur_per_kg --recurrence one_time --target 1.25:hard --channel both --location custom:12.5 --discovery strict --facet bio=true",
    );
    expect(result).toEqual({
      kind: "create",
      matchBasis: "exact",
      fields: ["Categoria", "Marca", "Linea", "Variante"],
      comparisonUnit: "eur_per_kg",
      facets: { bio: true },
      options: {
        recurrence: "one_time",
        targetUnitPrice: 1.25,
        targetBehavior: "hard",
        channel: "both",
        locationMode: "custom",
        customRadiusKm: 12.5,
        discoveryPolicy: "strict",
      },
    });
  });

  it("defaults generic watches to open discovery", () => {
    const result = parseWatchCommand("generic Categoria | eur_per_l");
    expect(result).toMatchObject({
      kind: "create",
      matchBasis: "generic",
      options: { discoveryPolicy: "open" },
    });
  });

  it("parses lifecycle and exclusion commands", () => {
    expect(parseWatchCommand(`pause ${watchId}`)).toEqual({ kind: "pause", watchId });
    expect(parseWatchCommand(`resume ${watchId}`)).toEqual({ kind: "resume", watchId });
    expect(parseWatchCommand(`delete ${watchId}`)).toEqual({ kind: "delete", watchId });
    expect(parseWatchCommand(`exclude ${watchId} source-a`)).toEqual({
      kind: "exclusion",
      watchId,
      sourceId: "source-a",
      excluded: true,
    });
  });

  it("updates options and clears targets", () => {
    expect(parseWatchOptions(["--target none"], {
      ...defaultWatchOptions,
      targetUnitPrice: 2,
      targetBehavior: "hard",
    })).toMatchObject({ targetUnitPrice: null, targetBehavior: null });
  });

  it("rejects fuzzy free-text exact watches and invalid ids", () => {
    expect(() => parseWatchCommand("exact just some title")).toThrow();
    expect(() => parseWatchCommand("pause not-a-uuid")).toThrow();
    expect(() => parseWatchOptions(["--target nope"], defaultWatchOptions)).toThrow();
  });
});
