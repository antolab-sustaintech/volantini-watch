import { describe, expect, it } from "vitest";
import { isSourceScanEnabled } from "../../config.js";
import { nuxtPayloadSettings } from "./settings.js";

describe("nuxtPayloadSettings", () => {
  it("requires explicit source enablement", () => {
    expect(() => nuxtPayloadSettings({})).toThrow(/disabled/);
    expect(() =>
      nuxtPayloadSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "reviewed",
      }),
    ).toThrow(/disabled/);
    expect(() =>
      nuxtPayloadSettings({ NUXT_PAYLOAD_ENABLED: "true" }, {
        baseUrl: "https://source.invalid",
        enabled: false,
        termsStatus: "reviewed",
      }),
    ).toThrow(/disabled/);
    expect(isSourceScanEnabled({ NUXT_PAYLOAD_ENABLED: "true" }, {
      baseUrl: "https://source.invalid",
      enabled: false,
      termsStatus: "reviewed",
    }, "NUXT_PAYLOAD")).toBe(false);
  });

  it("reads the reviewed database host and per-source overrides", () => {
    expect(
      nuxtPayloadSettings({
        NUXT_PAYLOAD_STORE_IDS: "SYN-001, SYN-002, SYN-001",
        NUXT_PAYLOAD_PUBLICATION_IDS: "volantino-sintetico",
        NUXT_PAYLOAD_REQUEST_INTERVAL_MS: "2000",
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
    expect(nuxtPayloadSettings({
      NUXT_PAYLOAD_ENABLED: "true",
      NUXT_PAYLOAD_BASE_URL: "https://source.invalid",
    })).toMatchObject({ baseUrl: "https://source.invalid" });
    expect(() =>
      nuxtPayloadSettings({}, {
        baseUrl: "https://source.invalid",
        enabled: true,
        termsStatus: "prohibited",
      }),
    ).toThrow(/prohibit/);
    expect(() =>
      nuxtPayloadSettings({
        NUXT_PAYLOAD_ENABLED: "true",
        NUXT_PAYLOAD_BASE_URL: "https://user:secret@source.invalid",
      }),
    ).toThrow(/without credentials/);
  });
});
