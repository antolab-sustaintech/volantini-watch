import { it } from "./i18n/it.js";
import { escapeTelegramHtml, type TelegramInlineKeyboard } from "./telegram.js";
import type { UnitPriceUnit } from "./unit-price.js";

export interface DigestOfferItem {
  alertEventId: string;
  matchId: string;
  watchId: string;
  matchBasis: "exact" | "brand" | "generic";
  outcome: "direct" | "needs_verification" | "alternative";
  rawTitle: string;
  brand: string | null;
  effectiveTotalPriceCents: number | null;
  promoPriceCents: number | null;
  basePriceCents: number;
  effectiveUnitPrice: number | null;
  unitPriceUnit: UnitPriceUnit | null;
  paidQuantity: number | null;
  receivedQuantity: number | null;
  conditions: string[];
  validFrom: string | null;
  validTo: string | null;
  sourceUrl: string;
  targetMet: boolean | null;
  oneTime: boolean;
  eligibleStoreCount?: number;
  promotedFromAlternative?: boolean;
}

export interface DigestDeliveryDraft {
  sequence: number;
  text: string;
  inlineKeyboard: TelegramInlineKeyboard;
}

function euros(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function short(value: string, max = 320): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function itemText(item: DigestOfferItem): string {
  const price = item.effectiveTotalPriceCents !== null
    ? it.digestTotalPrice(euros(item.effectiveTotalPriceCents))
    : it.digestHeadlinePrice(euros(item.promoPriceCents ?? item.basePriceCents));
  const title = escapeTelegramHtml(short(item.rawTitle));
  const lines = [
    `• <a href="${escapeTelegramHtml(item.sourceUrl)}">${title}</a> — <b>${price}</b>${item.targetMet ? " 🎯" : ""}`,
  ];
  lines.push(item.effectiveUnitPrice === null || item.unitPriceUnit === null
    ? it.digestUnitUnavailable
    : `${item.effectiveUnitPrice.toFixed(4).replace(".", ",")} ${it.digestUnitLabels[item.unitPriceUnit]}`);
  if (item.paidQuantity !== null || item.receivedQuantity !== null) {
    lines.push(it.digestQuantity(item.paidQuantity, item.receivedQuantity));
  }
  if (item.eligibleStoreCount !== undefined && item.eligibleStoreCount > 0) {
    lines.push(it.digestEligibleStores(item.eligibleStoreCount));
  }
  for (const condition of item.conditions) lines.push(it.digestCondition(escapeTelegramHtml(short(condition, 240))));
  if (item.validFrom || item.validTo) lines.push(it.digestValidity(item.validFrom, item.validTo));
  return lines.join("\n");
}

function buttons(item: DigestOfferItem): TelegramInlineKeyboard {
  if (item.outcome === "needs_verification") {
    return [[
      { text: it.confirmIdentity, callbackData: `i:c:${item.matchId}` },
      { text: it.rejectIdentity, callbackData: `i:r:${item.matchId}` },
      { text: it.ignore, callbackData: `i:i:${item.matchId}` },
    ]];
  }
  if (item.outcome === "alternative" || item.promotedFromAlternative) {
    const rows: TelegramInlineKeyboard = [[
      { text: it.keep, callbackData: `p:k:${item.matchId}` },
      { text: it.reject, callbackData: `p:r:${item.matchId}` },
    ]];
    return item.oneTime
      ? [...rows, [{ text: it.bought, callbackData: `b:${item.matchId}` }]]
      : rows;
  }
  if (item.oneTime) return [[{ text: it.bought, callbackData: `b:${item.matchId}` }]];
  return [];
}

const sectionLabels: Record<DigestOfferItem["outcome"], string> = {
  direct: it.direct,
  needs_verification: it.verification,
  alternative: it.alternatives,
};

export function renderDigest(
  items: DigestOfferItem[],
  digestDate: string,
  coverageWarnings: string[],
): DigestDeliveryDraft[] {
  const blocks: { text: string; item: DigestOfferItem }[] = [];
  let previousOutcome: DigestOfferItem["outcome"] | null = null;
  for (const item of items) {
    const section = item.outcome === previousOutcome ? "" : `\n<b>${sectionLabels[item.outcome]}</b>\n`;
    blocks.push({ text: `${section}${itemText(item)}`, item });
    previousOutcome = item.outcome;
  }
  const header = [`<b>${it.digestTitle(escapeTelegramHtml(digestDate))}</b>`];
  if (coverageWarnings.length > 0) {
    header.push(it.digestCoverage(coverageWarnings.map(escapeTelegramHtml).join("; ")));
  }
  const chunks: { text: string; keyboard: TelegramInlineKeyboard }[] = [];
  let text = `${header.join("\n")}\n`;
  let keyboard: TelegramInlineKeyboard = [];
  const flush = (): void => {
    if (chunks.length > 0 || blocks.length > 0) {
      chunks.push({ text: text.trimEnd(), keyboard });
    }
  };
  for (const block of blocks) {
    if (text.length + block.text.length + 1 > 3800 && blocks.length > 0) {
      flush();
      text = `<b>${it.digestContinued}</b>\n`;
      keyboard = [];
    }
    text += `\n${block.text}\n`;
    keyboard = [...keyboard, ...buttons(block.item)];
  }
  flush();
  return chunks.map((chunk, sequence) => ({
    sequence,
    text: chunk.text,
    inlineKeyboard: chunk.keyboard,
  }));
}
