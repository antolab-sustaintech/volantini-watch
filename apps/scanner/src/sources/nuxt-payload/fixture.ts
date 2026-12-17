import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixturesDirectory } from "../../repo-root.js";
import type { SourceFixtureResult } from "../contract.js";
import { mapNuxtPayloadProduct } from "./mapper.js";
import { parseCategoryPage, parseOffertePage } from "./publications.js";
import { NuxtPayloadProductSchema } from "./schemas.js";
import { parseStoresPage } from "./stores.js";

const FIXTURE_SOURCE = "https://source.invalid";

export async function runNuxtPayloadFixture(): Promise<SourceFixtureResult> {
  const directory = resolve(fixturesDirectory, "nuxt-payload");
  const [storesHtml, offerteHtml, flyerHtml] = await Promise.all([
    readFile(`${directory}/stores.html`, "utf8"),
    readFile(`${directory}/offerte.html`, "utf8"),
    readFile(`${directory}/flyer-page-1.html`, "utf8"),
  ]);
  const stores = parseStoresPage(storesHtml);
  const store = stores.find((candidate) => !candidate.isClosed) ?? stores[0];
  if (!store) throw new Error("Fixture must contain one open sample store");
  const publications = parseOffertePage(offerteHtml, FIXTURE_SOURCE);
  const publication = publications[0];
  if (!publication?.slug) throw new Error("Fixture must contain one flyer publication");
  const page = parseCategoryPage(flyerHtml, publication.slug);

  const offers: SourceFixtureResult["offers"] = [];
  let rejected = 0;
  let ignored = 0;
  for (const rawProduct of page.products) {
    const parsed = NuxtPayloadProductSchema.safeParse(rawProduct);
    if (!parsed.success) {
      rejected += 1;
      continue;
    }
    if (parsed.data.published === false) {
      ignored += 1;
      continue;
    }
    try {
      offers.push(
        mapNuxtPayloadProduct(parsed.data, {
          publicationId: "synthetic-publication-id",
          storeId: "synthetic-store-id",
          storeExternalId: store.externalId,
          fallbackValidFrom: publication.validFrom,
          fallbackValidTo: publication.validTo,
        }),
      );
    } catch {
      rejected += 1;
    }
  }
  return {
    stores: 1,
    publications: 1,
    offers,
    rejected,
    ignored,
  };
}
