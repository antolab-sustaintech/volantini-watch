import { describe, expect, it } from "vitest";
import { renderDigest } from "./digest.js";
import type { DigestOfferItem } from "./digest.js";

function item(overrides: Partial<DigestOfferItem> = {}): DigestOfferItem {
  return {
    alertEventId: "alert-synthetic",
    matchId: "match-synthetic",
    watchId: "watch-synthetic",
    matchBasis: "exact",
    outcome: "direct",
    rawTitle: "Prodotto sintetico 500 g",
    brand: "Marca sintetica",
    effectiveTotalPriceCents: 199,
    promoPriceCents: 249,
    basePriceCents: 299,
    effectiveUnitPrice: 3.98,
    unitPriceUnit: "eur_per_kg",
    paidQuantity: null,
    receivedQuantity: null,
    conditions: [],
    validFrom: "2026-12-10",
    validTo: "2026-12-16",
    sourceUrl: "https://example.invalid/offerta-sintetica",
    targetMet: false,
    oneTime: false,
    supermarketName: "Supermercato sintetico",
    ...overrides,
  };
}

describe("renderDigest", () => {
  it("separates direct, needs-verification, and alternative offers in input order", () => {
    const drafts = renderDigest(
      [
        item({ matchId: "match-direct", rawTitle: "Diretto sintetico" }),
        item({
          matchId: "match-verification",
          outcome: "needs_verification",
          rawTitle: "Da verificare sintetico",
        }),
        item({
          matchId: "match-alternative",
          outcome: "alternative",
          rawTitle: "Alternativa sintetica",
        }),
      ],
      "2026-12-10",
      [],
    );

    expect(drafts).toHaveLength(3);
    const combined = drafts.map((draft) => draft.text).join("\n");
    const direct = combined.indexOf("<b>Corrispondenze dirette</b>");
    const verification = combined.indexOf("<b>Da verificare</b>");
    const alternative = combined.indexOf("<b>Alternative</b>");
    expect(direct).toBeGreaterThanOrEqual(0);
    expect(verification).toBeGreaterThan(direct);
    expect(alternative).toBeGreaterThan(verification);
    expect(combined.indexOf("Diretto sintetico")).toBeGreaterThan(direct);
    expect(combined.indexOf("Da verificare sintetico")).toBeGreaterThan(verification);
    expect(combined.indexOf("Alternativa sintetica")).toBeGreaterThan(alternative);
    expect(drafts[0]?.inlineKeyboard).toEqual([]);
    expect(drafts[1]?.inlineKeyboard).toHaveLength(1);
    expect(drafts[2]?.inlineKeyboard).toHaveLength(1);
  });

  it("puts each actionable candidate in its own message with only its own buttons", () => {
    const drafts = renderDigest(
      [
        item({ matchId: "match-75cl", outcome: "needs_verification", rawTitle: "Prodotto 75 cl" }),
        item({ matchId: "match-33cl", outcome: "needs_verification", rawTitle: "Prodotto 33 cl" }),
      ],
      "2026-12-15",
      ["structured-json: partial"],
    );

    expect(drafts).toHaveLength(2);
    expect(drafts[0]?.text).toContain("Volantini Watch — 2026-12-15");
    expect(drafts[0]?.text).toContain("Copertura fonti: structured-json: partial");
    expect(drafts[0]?.text).toContain("Prodotto 75 cl");
    expect(drafts[0]?.text).not.toContain("Prodotto 33 cl");
    expect(drafts[0]?.inlineKeyboard).toEqual([[
      { text: "È questo prodotto", callbackData: "i:c:match-75cl" },
      { text: "Non è questo prodotto", callbackData: "i:r:match-75cl" },
      { text: "Ignora", callbackData: "i:i:match-75cl" },
    ]]);
    expect(drafts[1]?.text).not.toContain("Volantini Watch — 2026-12-15");
    expect(drafts[1]?.text).toContain("Prodotto 33 cl");
    expect(drafts[1]?.text).not.toContain("Prodotto 75 cl");
    expect(drafts[1]?.inlineKeyboard).toEqual([[
      { text: "È questo prodotto", callbackData: "i:c:match-33cl" },
      { text: "Non è questo prodotto", callbackData: "i:r:match-33cl" },
      { text: "Ignora", callbackData: "i:i:match-33cl" },
    ]]);
  });

  it("renders promotion totals, quantities, unit prices, conditions, validity, and plain titles", () => {
    const drafts = renderDigest(
      [
        item({
          effectiveTotalPriceCents: 600,
          promoPriceCents: 800,
          basePriceCents: 900,
          effectiveUnitPrice: 1.23456,
          unitPriceUnit: "eur_per_kg",
          paidQuantity: 2,
          receivedQuantity: 3,
          conditions: ["Tessera fedeltà sintetica", "Spesa minima 20 €"],
          validFrom: "2026-12-10",
          validTo: "2026-12-16",
          targetMet: true,
        }),
      ],
      "2026-12-10",
      [],
    );

    const text = drafts[0]?.text ?? "";
    expect(text).toContain(
      "Prodotto sintetico 500 g — <b>Totale: 6,00 €</b> 🎯",
    );
    expect(text).not.toContain("<a href=");
    expect(text).not.toContain("offerta-sintetica");
    expect(text).toContain("1,2346 EUR/kg");
    expect(text).toContain("Quantità: paghi 2, ricevi 3");
    expect(text).toContain("Supermercato: Supermercato sintetico");
    expect(text).not.toContain("Negozi");
    expect(text).toContain("Condizione: Tessera fedeltà sintetica");
    expect(text).toContain("Condizione: Spesa minima 20 €");
    expect(text).toContain("Validità: 2026-12-10 – 2026-12-16");
  });

  it("prints and escapes the supermarket name without store locations", () => {
    const drafts = renderDigest(
      [
        item({
          supermarketName: "Mercato <Centro>",
        }),
      ],
      "2026-12-10",
      [],
    );

    expect(drafts[0]?.text).toContain("Supermercato: Mercato &lt;Centro&gt;");
    expect(drafts[0]?.text).not.toContain("Negozi");
  });

  it("adds the purchased callback only to one-time direct offers", () => {
    const oneTime = renderDigest(
      [item({ matchId: "match-one-time", oneTime: true })],
      "2026-12-10",
      [],
    );
    const recurring = renderDigest(
      [item({ matchId: "match-recurring", oneTime: false })],
      "2026-12-10",
      [],
    );

    expect(oneTime[0]?.inlineKeyboard).toEqual([
      [{ text: "Acquistato", callbackData: "b:match-one-time" }],
    ]);
    expect(recurring[0]?.inlineKeyboard).toEqual([]);
  });

  it("keeps identity-verification and preference decision callbacks distinct", () => {
    const drafts = renderDigest(
      [
        item({
          matchId: "match-verification",
          outcome: "needs_verification",
        }),
        item({ matchId: "match-alternative", outcome: "alternative" }),
        item({ matchId: "match-promoted", outcome: "direct", promotedFromAlternative: true }),
      ],
      "2026-12-10",
      [],
    );

    expect(drafts).toHaveLength(3);
    expect(drafts[0]?.inlineKeyboard).toEqual([[
      { text: "È questo prodotto", callbackData: "i:c:match-verification" },
      { text: "Non è questo prodotto", callbackData: "i:r:match-verification" },
      { text: "Ignora", callbackData: "i:i:match-verification" },
    ]]);
    expect(drafts[1]?.inlineKeyboard).toEqual([[
      { text: "Accetta", callbackData: "p:k:match-alternative" },
      { text: "Rifiuta", callbackData: "p:r:match-alternative" },
    ]]);
    expect(drafts[2]?.inlineKeyboard).toEqual([[
      { text: "Accetta", callbackData: "p:k:match-promoted" },
      { text: "Rifiuta", callbackData: "p:r:match-promoted" },
    ]]);
  });

  it("escapes titles, links, conditions, dates, and coverage warnings", () => {
    const drafts = renderDigest(
      [
        item({
          rawTitle: '<Prodotto & "sintetico">',
          sourceUrl: 'https://example.invalid/?a=1&b="<test>"',
          conditions: ['Condizione <speciale> & "demo"'],
        }),
      ],
      "2026-12-10 <&>",
      ['Fonte <A> & "B"', "Seconda fonte & controllo"],
    );

    const text = drafts[0]?.text ?? "";
    expect(text).toContain(
      "<b>Volantini Watch — 2026-12-10 &lt;&amp;&gt;</b>",
    );
    expect(text).toContain(
      "⚠️ Copertura fonti: Fonte &lt;A&gt; &amp; &quot;B&quot;; Seconda fonte &amp; controllo",
    );
    expect(text).not.toContain("<a href=");
    expect(text).toContain("&lt;Prodotto &amp; &quot;sintetico&quot;&gt;");
    expect(text).toContain(
      "Condizione: Condizione &lt;speciale&gt; &amp; &quot;demo&quot;",
    );
  });

  it("accepts generic matches with unknown brand and unit price", () => {
    const drafts = renderDigest(
      [
        item({
          matchBasis: "generic",
          brand: null,
          effectiveUnitPrice: null,
          unitPriceUnit: null,
          targetMet: null,
        }),
      ],
      "2026-12-10",
      [],
    );

    expect(drafts[0]?.text).toContain("<b>Corrispondenze dirette</b>");
    expect(drafts[0]?.text).toContain("Prodotto sintetico 500 g");
    expect(drafts[0]?.text).toContain("Prezzo unitario non disponibile");
  });

  it("chunks long digests within 3800 characters without dropping offers", () => {
    const items = Array.from({ length: 24 }, (_, index) =>
      item({
        matchId: `match-${index}`,
        rawTitle: `Offerta sintetica ${index} ${"x".repeat(280)}`,
        conditions: [`Condizione sintetica ${index} ${"y".repeat(220)}`],
      }),
    );

    const drafts = renderDigest(items, "2026-12-10", []);

    expect(drafts.length).toBeGreaterThan(1);
    expect(drafts.map((draft) => draft.sequence)).toEqual(
      drafts.map((_, index) => index),
    );
    for (const draft of drafts) {
      expect(draft.text.length).toBeLessThanOrEqual(3800);
    }
    const combined = drafts.map((draft) => draft.text).join("\n");
    for (let index = 0; index < items.length; index += 1) {
      expect(combined.split(`Offerta sintetica ${index} `)).toHaveLength(2);
    }
  });

  it("produces deterministic output for the same input", () => {
    const items = [
      item({ matchId: "match-direct", oneTime: true }),
      item({ matchId: "match-verification", outcome: "needs_verification" }),
      item({ matchId: "match-alternative", outcome: "alternative" }),
    ];
    const warnings = ["Copertura sintetica incompleta"];

    expect(renderDigest(items, "2026-12-10", warnings)).toEqual(
      renderDigest(items, "2026-12-10", warnings),
    );
  });
});
