import { describe, expect, it } from "vitest";
import { isSourceScanEnabled } from "./config.js";
import { esselungaSettings } from "./sources/esselunga/settings.js";

describe("esselungaSettings", () => {
  it("requires an explicit source opt-in", () => {
    expect(() => esselungaSettings({})).toThrow(/disabled/);
  });

  it("validates public source settings without exposing credentials", () => {
    expect(
      esselungaSettings({
        ESSELUNGA_ENABLED: "true",
        ESSELUNGA_BASE_URL: "https://example.invalid/",
        ESSELUNGA_STORE_ABBREVS: "aaa,bbb,AAA",
      }),
    ).toEqual({
      baseUrl: "https://example.invalid",
      storeAbbrevs: ["AAA", "BBB"],
      requestIntervalMs: 1500,
      pageSize: 50,
      promotionIds: [],
    });
    expect(() =>
      esselungaSettings({
        ESSELUNGA_ENABLED: "true",
        ESSELUNGA_BASE_URL: "https://user:secret@example.invalid",
        ESSELUNGA_STORE_ABBREVS: "AAA",
      }),
    ).toThrow(/without credentials/);
  });

  it("reads the reviewed host from the database and allows derived store selection", () => {
    const settings = esselungaSettings({}, {
      baseUrl: "https://source.invalid",
      enabled: true,
      termsStatus: "reviewed",
    });
    expect(settings.baseUrl).toBe("https://source.invalid");
    expect(settings.storeAbbrevs).toEqual([]);
  });

  it("refuses a source whose terms prohibit automated collection", () => {
    expect(() =>
      esselungaSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: true,
        termsStatus: "prohibited",
      }),
    ).toThrow(/prohibit/);
  });

  it("keeps a disabled database source disabled even with an env opt-in", () => {
    expect(() =>
      esselungaSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "terms_not_found",
      }),
    ).toThrow(/disabled/);
    expect(() =>
      esselungaSettings({ ESSELUNGA_ENABLED: "true" }, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "terms_not_found",
      }),
    ).toThrow(/disabled/);
    expect(isSourceScanEnabled({ ESSELUNGA_ENABLED: "true" }, {
      baseUrl: "https://source.invalid",
      enabled: false,
      termsStatus: "terms_not_found",
    }, "ESSELUNGA")).toBe(false);
  });

  it("allows a local env-only configuration only when no database row exists", () => {
    expect(isSourceScanEnabled({ ESSELUNGA_ENABLED: "true" }, null, "ESSELUNGA")).toBe(true);
    expect(isSourceScanEnabled({}, null, "ESSELUNGA")).toBe(false);
  });
});
