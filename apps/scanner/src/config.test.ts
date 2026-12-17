import { describe, expect, it } from "vitest";
import { isSourceScanEnabled } from "./config.js";
import { structuredJsonSettings } from "./sources/structured-json/settings.js";

describe("structuredJsonSettings", () => {
  it("requires an explicit source opt-in", () => {
    expect(() => structuredJsonSettings({})).toThrow(/disabled/);
  });

  it("validates public source settings without exposing credentials", () => {
    expect(
      structuredJsonSettings({
        STRUCTURED_JSON_ENABLED: "true",
        STRUCTURED_JSON_BASE_URL: "https://example.invalid/",
        STRUCTURED_JSON_STORE_ABBREVS: "aaa,bbb,AAA",
      }),
    ).toEqual({
      baseUrl: "https://example.invalid",
      storeAbbrevs: ["AAA", "BBB"],
      requestIntervalMs: 1500,
      pageSize: 50,
      promotionIds: [],
    });
    expect(() =>
      structuredJsonSettings({
        STRUCTURED_JSON_ENABLED: "true",
        STRUCTURED_JSON_BASE_URL: "https://user:secret@example.invalid",
        STRUCTURED_JSON_STORE_ABBREVS: "AAA",
      }),
    ).toThrow(/without credentials/);
  });

  it("reads the reviewed host from the database and allows derived store selection", () => {
    const settings = structuredJsonSettings({}, {
      baseUrl: "https://source.invalid",
      enabled: true,
      termsStatus: "reviewed",
    });
    expect(settings.baseUrl).toBe("https://source.invalid");
    expect(settings.storeAbbrevs).toEqual([]);
  });

  it("refuses a source whose terms prohibit automated collection", () => {
    expect(() =>
      structuredJsonSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: true,
        termsStatus: "prohibited",
      }),
    ).toThrow(/prohibit/);
  });

  it("keeps a disabled database source disabled even with an env opt-in", () => {
    expect(() =>
      structuredJsonSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "terms_not_found",
      }),
    ).toThrow(/disabled/);
    expect(() =>
      structuredJsonSettings({ STRUCTURED_JSON_ENABLED: "true" }, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "terms_not_found",
      }),
    ).toThrow(/disabled/);
    expect(isSourceScanEnabled({ STRUCTURED_JSON_ENABLED: "true" }, {
      baseUrl: "https://source.invalid",
      enabled: false,
      termsStatus: "terms_not_found",
    }, "STRUCTURED_JSON")).toBe(false);
  });

  it("allows a local env-only configuration only when no database row exists", () => {
    expect(isSourceScanEnabled({ STRUCTURED_JSON_ENABLED: "true" }, null, "STRUCTURED_JSON")).toBe(true);
    expect(isSourceScanEnabled({}, null, "STRUCTURED_JSON")).toBe(false);
  });
});
