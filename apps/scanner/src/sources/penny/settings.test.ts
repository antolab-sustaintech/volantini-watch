import { describe, expect, it } from "vitest";
import { isSourceScanEnabled } from "../../config.js";
import { pennySettings } from "./settings.js";

describe("pennySettings", () => {
  it("requires explicit source enablement", () => {
    expect(() => pennySettings({})).toThrow(/disabled/);
    expect(() =>
      pennySettings({}, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "reviewed",
      }),
    ).toThrow(/disabled/);
    expect(() =>
      pennySettings({ PENNY_ENABLED: "true" }, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "reviewed",
      }),
    ).toThrow(/disabled/);
    expect(isSourceScanEnabled({ PENNY_ENABLED: "true" }, {
      baseUrl: "https://source.invalid",
      enabled: false,
      termsStatus: "reviewed",
    }, "PENNY")).toBe(false);
  });

  it("reads the reviewed database host and per-source overrides", () => {
    expect(
      pennySettings({
        PENNY_STORE_IDS: "SYN-001, SYN-002, SYN-001",
        PENNY_PUBLICATION_IDS: "volantino-sintetico",
        PENNY_REQUEST_INTERVAL_MS: "2000",
      }, {
        baseUrl: "https://source.invalid/",
        enabled: true,
        termsStatus: "terms_not_found",
      }),
    ).toEqual({
      baseUrl: "https://source.invalid",
      requestIntervalMs: 2000,
      storeIds: ["SYN-001", "SYN-002"],
      publicationFilters: ["volantino-sintetico"],
    });
  });

  it("supports local env-only dry-run configuration and rejects prohibited terms", () => {
    expect(pennySettings({
      PENNY_ENABLED: "true",
      PENNY_BASE_URL: "https://source.invalid",
    })).toMatchObject({ baseUrl: "https://source.invalid" });
    expect(() =>
      pennySettings({}, {
        baseUrl: "https://source.invalid",
        enabled: true,
        termsStatus: "prohibited",
      }),
    ).toThrow(/prohibit/);
    expect(() =>
      pennySettings({
        PENNY_ENABLED: "true",
        PENNY_BASE_URL: "https://user:secret@source.invalid",
      }),
    ).toThrow(/without credentials/);
  });
});
