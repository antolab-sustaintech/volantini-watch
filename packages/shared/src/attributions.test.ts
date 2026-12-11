import { describe, expect, it } from "vitest";
import { attributions } from "./attributions.js";

describe("attributions", () => {
  it("has unique, slug-shaped ids", () => {
    const ids = attributions.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("uses https links and non-empty license metadata", () => {
    for (const entry of attributions) {
      expect(entry.url).toMatch(/^https:\/\//);
      expect(entry.licenseUrl).toMatch(/^https:\/\//);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.license.length).toBeGreaterThan(0);
      expect(entry.usedFor.length).toBeGreaterThan(0);
    }
  });

  it("credits every source that contributes stored data", () => {
    expect(attributions.map((entry) => entry.id)).toContain("geonames-postal-codes");
  });
});
