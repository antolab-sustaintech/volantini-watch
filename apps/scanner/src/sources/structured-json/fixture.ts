import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixturesDirectory } from "../../repo-root.js";
import type { SourceFixtureResult } from "../contract.js";
import { mapStructuredJsonOffer } from "./mapper.js";
import { parsePublications } from "./publications.js";
import { parseDigitalGridResponse, parseStoresResponse } from "./schemas.js";

const FIXTURE_SOURCE = "https://source.invalid";

export async function runStructuredJsonFixture(): Promise<SourceFixtureResult> {
  const directory = resolve(fixturesDirectory, "structured-json");
  const [storesJson, offersJson, publicationsHtml] = await Promise.all([
    readFile(`${directory}/stores.json`, "utf8"),
    readFile(`${directory}/offer-page.json`, "utf8"),
    readFile(`${directory}/publications.html`, "utf8"),
  ]);
  const store = parseStoresResponse(JSON.parse(storesJson) as unknown)[0];
  if (!store) throw new Error("Fixture must contain one sample store");
  const publication = parsePublications(
    publicationsHtml,
    `${FIXTURE_SOURCE}/it-it/promozioni/volantini.aaa.html`,
  )[0];
  if (!publication) throw new Error("Fixture must contain one digital publication");
  const page = parseDigitalGridResponse(JSON.parse(offersJson) as unknown);
  const offers: SourceFixtureResult["offers"] = [];
  let mappingErrors = 0;
  for (const item of page.items) {
    try {
      offers.push(
        mapStructuredJsonOffer(item, {
          publicationId: "synthetic-publication-id",
          storeAbbrev: store.abbrev,
          storeId: "synthetic-store-id",
          fallbackValidFrom: publication.startDate,
          fallbackValidTo: publication.endDate,
        }),
      );
    } catch {
      mappingErrors += 1;
    }
  }
  return {
    stores: 1,
    publications: 1,
    offers,
    rejected: page.invalidItems.length + mappingErrors,
    ignored: page.ignoredItemCount,
  };
}
