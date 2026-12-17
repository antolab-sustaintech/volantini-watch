export { canonicalOfferIdentity, titleVariantOfferKey } from "./offer-identity.js";
export type { OfferChannel, OfferIdentityInput } from "./offer-identity.js";
export { calculatePromotion } from "./promotion.js";
export type { PromotionInput, PromotionResult } from "./promotion.js";
export { parseQuantity, quantityFromAmount } from "./quantity.js";
export type { ParsedQuantity, QuantityUnit } from "./quantity.js";
export { calculateEffectiveUnitPrice } from "./unit-price.js";
export type { EffectiveUnitPrice, UnitPriceUnit } from "./unit-price.js";
export { canonicalProductIdentity, normalizeProductText } from "./product-identity.js";
export type { ProductFacets, ProductIdentityInput } from "./product-identity.js";
export { it, watchCommandHelp } from "./i18n/it.js";
export { attributions } from "./attributions.js";
export type { Attribution } from "./attributions.js";
export * from "./matching.js";
export { renderDigest } from "./digest.js";
export type { DigestDeliveryDraft, DigestOfferItem } from "./digest.js";
export { romeCalendarDate } from "./rome-date.js";
export {
  createTelegramClient,
  escapeTelegramHtml,
  telegramCallbackQuerySchema,
  telegramChatSchema,
  telegramIdSchema,
  telegramMessageSchema,
  telegramUpdateSchema,
  telegramUserSchema,
  verifyTelegramWebhookSecret,
} from "./telegram.js";
export type {
  TelegramCallbackQuery,
  TelegramChat,
  TelegramClient,
  TelegramClientOptions,
  TelegramId,
  TelegramInlineKeyboard,
  TelegramInlineKeyboardButton,
  TelegramMessage,
  TelegramSendMessageInput,
  TelegramUpdate,
  TelegramUser,
} from "./telegram.js";
