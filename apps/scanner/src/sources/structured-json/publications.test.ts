import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
} from "./client.js";
import { parseItalianValidity, parsePublications } from "./publications.js";

const BASE_URL = "https://source.invalid";

describe("structured-json publications and URLs", () => {
  it("builds the documented zero-based AEM digital-grid selector URL", () => {
    expect(
      buildDigitalGridUrl(BASE_URL, {
        abbrev: "AAA",
        page: 0,
        rows: 20,
        codPromo: "SYN-PROMO-001",
      }).toString(),
    ).toBe(
      "https://source.invalid/services/istituzionale35/digital-grid.condition:nav_menu.abbrev:AAA.page:0.rows:20.codPromo:SYN-PROMO-001.json",
    );
    expect(buildStorePublicationsUrl(BASE_URL, "AAA").pathname).toBe(
      "/it-it/promozioni/volantini.aaa.html",
    );
  });

  it("rejects invalid pagination values instead of making a request", () => {
    expect(() =>
      buildDigitalGridUrl(BASE_URL, {
        abbrev: "AAA",
        page: -1,
        rows: 20,
        codPromo: "SYN-PROMO-001",
      }),
    ).toThrow(RangeError);
  });

  it("parses promotion ids, titles, dates, and digital-grid links", async () => {
    const html = await readFile(
      new URL(
        "../../../../../fixtures/structured-json/publications.html",
        import.meta.url,
      ),
      "utf8",
    );
    const publications = parsePublications(
      html,
      `${BASE_URL}/it-it/promozioni/volantini.aaa.html`,
    );

    expect(publications).toHaveLength(2);
    expect(publications[0]).toEqual({
      codPromo: "SYN-PROMO-001",
      title: "Volantino sintetico Alpha",
      startDate: "2027-01-07",
      endDate: "2027-01-13",
      digitalGridUrl:
        "https://source.invalid/it-it/promozioni/volantini/volantino-digitale.offerte-sintetiche.AAA.SYN-PROMO-001.html",
    });
    expect(publications[1]).toMatchObject({
      codPromo: "SYN-PROMO-002",
      startDate: "2027-01-14",
      endDate: "2027-01-20",
    });
  });

  it("parses real-world Italian date text and year boundaries", () => {
    const reference = new Date("2026-12-09T12:00:00Z");
    expect(parseItalianValidity("Dal 30 Novembre al 13 Dicembre", reference)).toEqual({
      startDate: "2026-11-30",
      endDate: "2026-12-13",
    });
    expect(parseItalianValidity("Dal 27 Dicembre al 3 Gennaio", reference)).toEqual({
      startDate: "2026-12-27",
      endDate: "2027-01-03",
    });
    expect(parseItalianValidity("Fino al 31 Dicembre 2026", reference)).toEqual({
      startDate: null,
      endDate: "2026-12-31",
    });
    expect(parseItalianValidity("Data non presente", reference)).toEqual({
      startDate: null,
      endDate: null,
    });
  });
});
