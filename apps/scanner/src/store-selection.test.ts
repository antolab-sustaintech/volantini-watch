import { describe, expect, it } from "vitest";
import { selectStoresToScan, type ScanLocation, type ScanStore } from "./store-selection.js";

const bergamo = { latitude: 45.6948, longitude: 9.6702 };

function store(externalId: string, lat: number, lon: number, isClosed = false): ScanStore {
  return { externalId, lat, lon, isClosed };
}

const near = store("NEAR", 45.6983, 9.6773); // ~0.7 km
const far = store("FAR", 45.4642, 9.19); // Milan, ~50 km
const shut = store("SHUT", 45.6983, 9.6773, true);

function location(overrides: Partial<ScanLocation> = {}): ScanLocation {
  return { coordinates: bergamo, radiusKm: 10, anywhere: false, ...overrides };
}

describe("selectStoresToScan", () => {
  it("keeps only stores inside the radius", () => {
    expect(selectStoresToScan([near, far], [location()]).map((s) => s.externalId)).toEqual(["NEAR"]);
  });

  it("honours a custom radius", () => {
    expect(selectStoresToScan([near, far], [location({ radiusKm: 60 })]).map((s) => s.externalId)).toEqual([
      "FAR",
      "NEAR",
    ]);
  });

  it("drops closed stores even when nearby", () => {
    expect(selectStoresToScan([near, shut], [location()]).map((s) => s.externalId)).toEqual(["NEAR"]);
  });

  it("admits every open store for an anywhere watch", () => {
    expect(
      selectStoresToScan([near, far, shut], [location({ anywhere: true })]).map((s) => s.externalId),
    ).toEqual(["FAR", "NEAR"]);
  });

  it("ignores watches whose coordinates are unknown", () => {
    expect(selectStoresToScan([near], [location({ coordinates: null })])).toEqual([]);
    expect(selectStoresToScan([near], [location({ radiusKm: null })])).toEqual([]);
    expect(selectStoresToScan([near], [])).toEqual([]);
  });

  it("deduplicates stores matched by several watches and sorts by external id", () => {
    const other = store("ANOTHER", 45.70, 9.67);
    const selected = selectStoresToScan([near, other], [location(), location({ radiusKm: 20 })]);
    expect(selected.map((s) => s.externalId)).toEqual(["ANOTHER", "NEAR"]);
  });
});
