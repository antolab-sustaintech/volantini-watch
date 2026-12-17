import type { Sql, TransactionSql } from "postgres";

type QuerySql = Sql | TransactionSql;
import {
  escapeTelegramHtml,
  it,
  romeCalendarDate,
  watchCommandHelp,
  type TelegramCallbackQuery,
  type TelegramInlineKeyboard,
  type TelegramMessage,
} from "@volantini-watch/shared";
import {
  createCriteriaWatch,
  createExactWatch,
  decideIdentity,
  cancelProfileDeletion,
  confirmProfileDeletion,
  deleteWatch,
  getWatch,
  listChainExclusions,
  listSources,
  listIdentityCandidates,
  listOffersForWatch,
  listWatches,
  markWatchPurchased,
  matchForCallback,
  matchOwnerWatches,
  profileByTelegramId,
  requestProfileDeletion,
  setChainExclusion,
  setProfileCap,
  setProfileRadius,
  setWatchPreference,
  setWatchStatus,
  startOwner,
  updateWatchOptions,
  type WatchRecord,
} from "@volantini-watch/db";
import { isWatchId, parseWatchCommand, parseWatchOptions } from "./watch-command";

function isDatabaseError(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "code" in error && typeof (error as { code?: unknown }).code === "string" &&
    "severity_local" in error;
}

export interface BotMessageResponse {
  text: string;
  inlineKeyboard?: TelegramInlineKeyboard;
}

function commandName(text: string): string {
  return (text.trim().split(/\s+/, 1)[0] ?? "").split("@", 1)[0] ?? "";
}

function privateSender(message: TelegramMessage): string | null {
  if (message.chat.type !== "private" || !message.from || message.from.id !== message.chat.id) {
    return null;
  }
  return message.from.id;
}

function privateCallback(callback: TelegramCallbackQuery): boolean {
  return callback.message?.chat.type === "private" && callback.message.chat.id === callback.from.id;
}

function watchLabel(watch: WatchRecord): string {
  const identity = [watch.category, watch.brand, watch.productLine, watch.variant]
    .filter((value) => value !== null)
    .join(" / ");
  return [
    `<b>${escapeTelegramHtml(identity)}</b>`,
    `<code>${watch.id}</code>`,
    `${watch.matchBasis} · ${watch.status} · ${watch.recurrence}`,
    `${watch.channel} · ${watch.locationMode}${watch.customRadiusKm === null ? "" : ` ${watch.customRadiusKm} km`} · ${watch.discoveryPolicy}`,
    watch.targetUnitPrice === null
      ? it.watchUnit(watch.comparisonUnit)
      : it.watchTarget(watch.targetUnitPrice, watch.comparisonUnit, watch.targetBehavior ?? ""),
  ].join("\n");
}

async function handleWatch(sql: QuerySql, userId: string, text: string): Promise<BotMessageResponse> {
  const command = parseWatchCommand(text);
  if (command.kind === "create") {
    const [category, brand, productLine, variant] = command.fields;
    if (!category) throw new Error("Category required");
    if (command.matchBasis === "exact") {
      if (!brand || !productLine || !variant) throw new Error("Exact identity required");
      const watch = await createExactWatch(sql, userId, {
        category,
        brand,
        productLine,
        variant,
        facets: command.facets,
        comparisonUnit: command.comparisonUnit,
        options: command.options,
      });
      return { text: `${it.watchCreated}\n\n${watchLabel(watch)}` };
    }
    const watch = await createCriteriaWatch(sql, userId, {
      matchBasis: command.matchBasis,
      category,
      brand: command.matchBasis === "brand" ? (brand ?? null) : null,
      facets: command.facets,
      comparisonUnit: command.comparisonUnit,
      options: command.options,
    });
    return { text: `${it.watchCreated}\n\n${watchLabel(watch)}` };
  }
  if (command.kind === "set") {
    const existing = await getWatch(sql, userId, command.watchId);
    if (!existing) return { text: it.watchNotFound };
    const options = parseWatchOptions(command.flags, existing);
    const watch = await updateWatchOptions(sql, userId, command.watchId, options);
    return { text: watch ? `${it.watchUpdated}\n\n${watchLabel(watch)}` : it.watchNotFound };
  }
  if (command.kind === "delete") {
    return { text: (await deleteWatch(sql, userId, command.watchId)) ? it.watchDeleted : it.watchNotFound };
  }
  if (command.kind === "pause" || command.kind === "resume") {
    const watch = await setWatchStatus(
      sql,
      userId,
      command.watchId,
      command.kind === "pause" ? "paused" : "active",
    );
    return {
      text: watch
        ? `${command.kind === "pause" ? it.watchPaused : it.watchResumed}\n\n${watchLabel(watch)}`
        : it.watchNotFound,
    };
  }
  if (command.kind === "exclusion") {
    await setChainExclusion(sql, userId, command.sourceId, command.excluded, command.watchId);
    return { text: command.excluded ? it.chainExcluded : it.chainIncluded };
  }
  throw new Error("Unsupported watch command");
}

export async function handleOwnerMessage(
  sql: QuerySql,
  message: TelegramMessage,
  ownerTelegramId: string,
): Promise<BotMessageResponse | null> {
  const sender = privateSender(message);
  if (!sender || sender !== ownerTelegramId || !message.text) return null;
  const command = commandName(message.text);
  if (command === "/start") {
    const profile = await startOwner(sql, {
      telegramUserId: sender,
      telegramChatId: message.chat.id,
      ownerTelegramId,
    });
    return profile ? { text: it.start } : null;
  }
  const profile = await profileByTelegramId(sql, sender);
  if (!profile) return { text: it.profileMissing };
  try {
    if (command === "/help") return { text: `${it.help}\n\n${watchCommandHelp}` };
    if (command === "/cap") {
      const cap = message.text.slice(command.length).trim();
      if (!/^\d{5}$/.test(cap)) return { text: it.invalidCommand };
      return { text: (await setProfileCap(sql, profile.id, cap)) ? it.capSaved : it.capUnknown };
    }
    if (command === "/radius") {
      const radius = Number(message.text.slice(command.length).trim());
      if (!Number.isFinite(radius) || radius <= 0 || radius > 200) return { text: it.invalidCommand };
      await setProfileRadius(sql, profile.id, radius);
      return { text: it.radiusSaved };
    }
    if (command === "/chains") {
      const [sources, excluded] = await Promise.all([
        listSources(sql),
        listChainExclusions(sql, profile.id),
      ]);
      if (sources.length === 0) return { text: it.noSources };
      const excludedSet = new Set(excluded);
      return {
        text: sources.map((source) => `${escapeTelegramHtml(source.id)}: ${excludedSet.has(source.id) ? it.chainExcludedStatus : it.chainIncludedStatus}`).join("\n"),
        inlineKeyboard: sources.map((source) => [{
          text: `${excludedSet.has(source.id) ? "✓" : "×"} ${source.id}`,
          callbackData: `c:${source.id}:${excludedSet.has(source.id) ? 0 : 1}`,
        }]),
      };
    }
    if (command === "/watch") {
      return await handleWatch(sql, profile.id, message.text.slice(command.length).trim());
    }
    if (command === "/pause" || command === "/resume") {
      return await handleWatch(sql, profile.id, `${command.slice(1)} ${message.text.slice(command.length).trim()}`);
    }
    if (command === "/list") {
      const watches = await listWatches(sql, profile.id);
      return { text: watches.length === 0 ? it.noWatches : watches.map(watchLabel).join("\n\n") };
    }
    if (command === "/candidates") {
      const candidates = await listIdentityCandidates(sql, profile.id);
      if (candidates.items.length === 0) return { text: it.noCandidates };
      const blocks = candidates.items.map((candidate, index) => {
        const identity = [candidate.category, candidate.brand, candidate.productLine, candidate.variant]
          .filter((value): value is string => value !== null)
          .join(" / ");
        const cents = candidate.effectiveTotalPriceCents ?? candidate.promoPriceCents ?? candidate.basePriceCents;
        const title = candidate.rawTitle.length <= 240
          ? candidate.rawTitle
          : `${candidate.rawTitle.slice(0, 239)}…`;
        return [
          `<b>${index + 1}. ${escapeTelegramHtml(title)}</b>`,
          escapeTelegramHtml(it.candidateWatch(identity)),
          it.candidatePrice((cents / 100).toFixed(2).replace(".", ",")),
          it.candidateValidity(candidate.validFrom, candidate.validTo),
        ].join("\n");
      });
      return {
        text: `${it.candidateHeader(candidates.items.length, candidates.total)}\n\n${blocks.join("\n\n")}`,
        inlineKeyboard: candidates.items.map((candidate) => [{
          text: it.confirmIdentity,
          callbackData: `i:c:${candidate.matchId}`,
        }, {
          text: it.rejectIdentity,
          callbackData: `i:r:${candidate.matchId}`,
        }, {
          text: it.ignore,
          callbackData: `i:i:${candidate.matchId}`,
        }]),
      };
    }
    if (command === "/offers") {
      const watchId = message.text.slice(command.length).trim();
      if (!isWatchId(watchId)) return { text: it.invalidCommand };
      const watch = await getWatch(sql, profile.id, watchId);
      if (!watch) return { text: it.watchNotFound };
      // Re-evaluate stored public offers against the current watch settings
      // instead of waiting for the next source-fetch scan.
      await matchOwnerWatches(sql, profile.id, romeCalendarDate());
      const offers = await listOffersForWatch(sql, profile.id, watchId);
      return {
        text: offers.length === 0
          ? it.noOffers
          : offers.map((offer) => {
              const unit = offer.effectiveUnitPrice === null || offer.unitPriceUnit === null
                ? it.offerUnitUnavailable
                : `${offer.effectiveUnitPrice.toFixed(4)} ${offer.unitPriceUnit}`;
              const conditions = offer.conditions.length > 0 ? ` — ${offer.conditions.join("; ").slice(0, 240)}` : "";
              const supermarket = ` — ${escapeTelegramHtml(offer.supermarketName)}`;
              return `• [${offer.outcome}] ${escapeTelegramHtml(offer.rawTitle.slice(0, 300))} — ${(offer.totalPriceCents / 100).toFixed(2)} €; ${unit}${supermarket}${escapeTelegramHtml(conditions)}`;
            }).join("\n"),
      };
    }
    if (command === "/privacy") return { text: it.privacy };
    if (command === "/delete") {
      const token = await requestProfileDeletion(sql, profile.id);
      if (!token) return { text: it.staleAction };
      return {
        text: it.deleteWarning,
        inlineKeyboard: [[
          { text: it.deleteConfirm, callbackData: `d:c:${token}` },
          { text: it.deleteCancel, callbackData: `d:x:${token}` },
        ]],
      };
    }
    return { text: it.invalidCommand };
  } catch (error) {
    if (isDatabaseError(error)) throw error;
    return { text: it.invalidCommand };
  }
}

export async function handleOwnerCallback(
  sql: QuerySql,
  callback: TelegramCallbackQuery,
  ownerTelegramId: string,
): Promise<string | null> {
  if (callback.from.id !== ownerTelegramId || !callback.data || !privateCallback(callback)) return null;
  const profile = await profileByTelegramId(sql, callback.from.id);
  if (!profile) return null;
  try {
    const deletion = /^d:([cx]):([0-9a-f-]{36})$/.exec(callback.data);
    if (deletion?.[1] && deletion[2]) {
      if (deletion[1] === "c") {
        return (await confirmProfileDeletion(sql, profile.id, deletion[2]))
          ? it.profileDeleted
          : it.staleAction;
      }
      return (await cancelProfileDeletion(sql, profile.id, deletion[2]))
        ? it.ignored
        : it.staleAction;
    }
    const chain = /^c:([a-z0-9_-]+):([01])$/.exec(callback.data);
    if (chain?.[1] && chain[2]) {
      await setChainExclusion(sql, profile.id, chain[1], chain[2] === "1");
      return chain[2] === "1" ? it.chainExcluded : it.chainIncluded;
    }
    const action = /^([ip]):([crik]):([0-9a-f-]{36})$/.exec(callback.data);
    if (!action?.[1] || !action[2] || !action[3]) return it.staleAction;
    const [, family, operation, matchId] = action;
    const match = await matchForCallback(sql, profile.id, matchId);
    if (!match) return it.staleAction;
    if (family === "i") {
      if (match.outcome !== "needs_verification") return it.staleAction;
      if (operation === "r" || operation === "c") {
        await decideIdentity(
          sql,
          profile.id,
          match.watchId,
          match.aliasId,
          operation === "c" ? "confirmed" : "rejected",
        );
        return operation === "c" ? it.identityConfirmed : it.identityRejected;
      }
      if (operation === "i") return it.ignored;
      return it.staleAction;
    }
    if (family === "p" && (operation === "k" || operation === "r")) {
      if (match.outcome !== "alternative" && !match.promotedFromAlternative) return it.staleAction;
      const target = match.productId
        ? { productId: match.productId }
        : match.brandKey
          ? { brandKey: match.brandKey }
          : null;
      if (!target) return it.staleAction;
      await setWatchPreference(sql, profile.id, match.watchId, target, operation === "k" ? "keep" : "reject");
      return operation === "k" ? it.preferenceKept : it.preferenceRejected;
    }
    return it.staleAction;
  } catch (error) {
    if (isDatabaseError(error)) throw error;
    return it.staleAction;
  }
}

export async function handlePurchasedCallback(
  sql: QuerySql,
  callback: TelegramCallbackQuery,
  ownerTelegramId: string,
): Promise<string | null> {
  if (callback.from.id !== ownerTelegramId || !callback.data?.startsWith("b:") || !privateCallback(callback)) return null;
  const matchId = callback.data.slice(2);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(matchId)) return it.staleAction;
  const profile = await profileByTelegramId(sql, callback.from.id);
  if (!profile) return null;
  try {
    const match = await matchForCallback(sql, profile.id, matchId);
    if (!match || match.outcome !== "direct") return it.staleAction;
    return (await markWatchPurchased(sql, profile.id, match.watchId)) ? it.purchased : it.notPurchasable;
  } catch (error) {
    if (isDatabaseError(error)) throw error;
    return it.staleAction;
  }
}
