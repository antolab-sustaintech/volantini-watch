import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixturesDirectory } from "../../repo-root.js";
import type { SourceFixtureResult } from "../contract.js";
import {
  embeddedJsonProductValidity,
  mapEmbeddedJsonProduct,
} from "./mapper.js";
import {
  parseCityStores,
  parseHomePublicationLinks,
  parseOfferPage,
} from "./parsers.js";
import { EmbeddedJsonProductSchema } from "./schemas.js";

const FIXTURE_SOURCE = "https://source.invalid";

export async function runEmbeddedJsonFixture(): Promise<SourceFixtureResult> {
  const directory = resolve(fixturesDirectory, "embedded-json");
  const [cityStoresJson, homeHtml, offerHtml] = await Promise.all([
    readFile(`${directory}/city-stores.json`, "utf8"),
    readFile(`${directory}/home.html`, "utf8"),
    readFile(`${directory}/offer-page.html`, "utf8"),
  ]);
  const stores = parseCityStores(JSON.parse(cityStoresJson) as unknown);
  const store = stores.find((candidate) => !candidate.isClosed) ?? stores[0];
  if (!store) throw new Error("Fixture must contain one open sample store");
  const links = parseHomePublicationLinks(homeHtml, FIXTURE_SOURCE);
  const link = links[0];
  if (!link) throw new Error("Fixture must contain one publication link");
  const parsed = parseOfferPage(offerHtml);
  let fallbackValidFrom: string | null = null;
  let fallbackValidTo: string | null = null;
  for (const rawProduct of parsed.products) {
    const product = EmbeddedJsonProductSchema.safeParse(rawProduct);
    if (!product.success) continue;
    const validity = embeddedJsonProductValidity(product.data);
    if (validity.validFrom && (!fallbackValidFrom || validity.validFrom < fallbackValidFrom)) {
      fallbackValidFrom = validity.validFrom;
    }
    if (validity.validTo && (!fallbackValidTo || validity.validTo > fallbackValidTo)) {
      fallbackValidTo = validity.validTo;
    }
  }
  const offers: SourceFixtureResult["offers"] = [];
  let rejected = 0;
  let ignored = 0;
  for (const rawProduct of parsed.products) {
    const product = EmbeddedJsonProductSchema.safeParse(rawProduct);
    if (!product.success) {
      rejected += 1;
      continue;
    }
    if (product.data.preventSelling === true) {
      ignored += 1;
      continue;
    }
    try {
      offers.push(
        ...mapEmbeddedJsonProduct(product.data, {
          publicationId: "synthetic-publication-id",
          storeId: "synthetic-store-id",
          storeExternalId: store.externalId,
          fallbackValidFrom,
          fallbackValidTo,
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
