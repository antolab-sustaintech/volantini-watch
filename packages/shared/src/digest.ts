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
  eligibleStoreNames?: string[];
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
    `• ${title} — <b>${price}</b>${item.targetMet ? " 🎯" : ""}`,
  ];
  lines.push(item.effectiveUnitPrice === null || item.unitPriceUnit === null
    ? it.digestUnitUnavailable
    : `${item.effectiveUnitPrice.toFixed(4).replace(".", ",")} ${it.digestUnitLabels[item.unitPriceUnit]}`);
  if (item.paidQuantity !== null || item.receivedQuantity !== null) {
    lines.push(it.digestQuantity(item.paidQuantity, item.receivedQuantity));
  }
  if (item.eligibleStoreCount !== undefined && item.eligibleStoreCount > 0) {
    const names = item.eligibleStoreNames?.filter((name) => name.length > 0) ?? [];
    lines.push(names.length > 0
      ? it.digestEligibleStoresNamed(
          item.eligibleStoreCount,
          names.map((name) => escapeTelegramHtml(short(name, 120))).join(", "),
        )
      : it.digestEligibleStores(item.eligibleStoreCount));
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
  const headerLines = [`<b>${it.digestTitle(escapeTelegramHtml(digestDate))}</b>`];
  if (coverageWarnings.length > 0) {
    headerLines.push(it.digestCoverage(coverageWarnings.map(escapeTelegramHtml).join("; ")));
  }
  const header = headerLines.join("\n");
  const drafts: { text: string; keyboard: TelegramInlineKeyboard }[] = [];
  let headerPending = true;
  const withHeader = (text: string): string => {
    if (!headerPending) return text;
    headerPending = false;
    return `${header}\n\n${text}`;
  };

  let groupText = "";
  let groupLength = 0;
  const flushGroup = (): void => {
    if (!groupText) return;
    drafts.push({ text: withHeader(groupText.trimEnd()), keyboard: [] });
    groupText = "";
    groupLength = 0;
  };

  for (const item of items) {
    const label = `<b>${sectionLabels[item.outcome]}</b>`;
    const body = itemText(item);
    const keyboard = buttons(item);

    // Telegram attaches one keyboard to the entire message. Items with actions
    // therefore get a dedicated message so their buttons cannot be confused
    // with the actions of another offer.
    if (keyboard.length > 0) {
      flushGroup();
      drafts.push({
        text: withHeader(`${label}\n${body}`),
        keyboard,
      });
      continue;
    }

    if (groupText) {
      if (groupLength + body.length + 1 > 3800) {
        flushGroup();
        groupText = `<b>${it.digestContinued}</b>\n\n${body}\n`;
        groupLength = groupText.length;
        continue;
      }
      groupText += `\n${body}\n`;
      groupLength += body.length + 2;
    } else {
      groupText = `${label}\n${body}\n`;
      groupLength = groupText.length;
    }
  }
  flushGroup();

  return drafts.map((draft, sequence) => ({
    sequence,
    text: draft.text,
    inlineKeyboard: draft.keyboard,
  }));
}
