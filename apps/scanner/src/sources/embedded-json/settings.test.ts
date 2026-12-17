import { describe, expect, it } from "vitest";
import { isSourceScanEnabled } from "../../config.js";
import { embeddedJsonSettings } from "./settings.js";

describe("embeddedJsonSettings", () => {
  it("requires explicit enablement and honors the database kill switch", () => {
    expect(() => embeddedJsonSettings({})).toThrow(/disabled/);
    expect(() =>
      embeddedJsonSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: true,
        termsStatus: "prohibited",
      }),
    ).toThrow(/prohibit/);
    expect(isSourceScanEnabled({ EMBEDDED_JSON_ENABLED: "true" }, {
      baseUrl: "https://source.invalid",
      enabled: false,
      termsStatus: "terms_not_found",
    }, "EMBEDDED_JSON")).toBe(false);
  });

  it("reads reviewed host and per-source filters", () => {
    expect(
      embeddedJsonSettings({
        EMBEDDED_JSON_STORE_IDS: "SYN-001, SYN-002, SYN-001",
        EMBEDDED_JSON_PUBLICATION_IDS: "9000001",
        EMBEDDED_JSON_REQUEST_INTERVAL_MS: "2000",
      }, {
        baseUrl: "https://source.invalid/",
        enabled: true,
        termsStatus: "terms_not_found",
      }),
    ).toEqual({
      baseUrl: "https://source.invalid",
      requestIntervalMs: 2000,
      storeIds: ["SYN-001", "SYN-002"],
      publicationFilters: ["9000001"],
    });
  });

  it("supports local env-only dry runs and validates plain origins", () => {
    expect(embeddedJsonSettings({
      EMBEDDED_JSON_ENABLED: "true",
      EMBEDDED_JSON_BASE_URL: "https://source.invalid",
    })).toMatchObject({ baseUrl: "https://source.invalid" });
    expect(() =>
      embeddedJsonSettings({
        EMBEDDED_JSON_ENABLED: "true",
        EMBEDDED_JSON_BASE_URL: "https://user:secret@source.invalid",
      }),
    ).toThrow(/without credentials/);
  });
});
