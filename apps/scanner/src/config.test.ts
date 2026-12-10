import { describe, expect, it } from "vitest";
import { pilotChainSettings } from "./config.js";

describe("pilotChainSettings", () => {
  it("requires an explicit source opt-in", () => {
    expect(() => pilotChainSettings({})).toThrow(/disabled/);
  });

  it("validates public source settings without exposing credentials", () => {
    expect(
      pilotChainSettings({
        PILOT_CHAIN_ENABLED: "true",
        PILOT_CHAIN_BASE_URL: "https://example.invalid/",
        PILOT_CHAIN_STORE_ABBREVS: "aaa,bbb,AAA",
      }),
    ).toEqual({
      baseUrl: "https://example.invalid",
      storeAbbrevs: ["AAA", "BBB"],
      requestIntervalMs: 1500,
      pageSize: 50,
      promotionIds: [],
    });
    expect(() =>
      pilotChainSettings({
        PILOT_CHAIN_ENABLED: "true",
        PILOT_CHAIN_BASE_URL: "https://user:secret@example.invalid",
        PILOT_CHAIN_STORE_ABBREVS: "AAA",
      }),
    ).toThrow(/without credentials/);
  });
});
