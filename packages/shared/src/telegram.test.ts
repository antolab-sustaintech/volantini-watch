import { describe, expect, it } from "vitest";
import {
  createTelegramClient,
  escapeTelegramHtml,
  telegramIdSchema,
  telegramUpdateSchema,
  verifyTelegramWebhookSecret,
} from "./telegram.js";

const validMessage = {
  message_id: 101,
  from: { id: 9_007_199_254_740_991, first_name: "Not retained" },
  chat: { id: -1_000_000_000_001, type: "supergroup", title: "Not retained" },
  text: "/start",
  entities: [{ type: "bot_command", offset: 0, length: 6 }],
};

describe("Telegram update schemas", () => {
  it("validates messages, preserves safe ids as decimal strings, and strips extras", () => {
    const result = telegramUpdateSchema.parse({
      update_id: 42,
      message: validMessage,
      unsupported_future_field: { ignored: true },
    });

    expect(result).toEqual({
      update_id: "42",
      message: {
        message_id: "101",
        from: { id: "9007199254740991" },
        chat: { id: "-1000000000001", type: "supergroup" },
        text: "/start",
      },
    });
  });

  it("validates callback queries", () => {
    const result = telegramUpdateSchema.parse({
      update_id: 43,
      callback_query: {
        id: "callback-1",
        from: { id: 123 },
        message: validMessage,
        data: "watch:pause:abc",
        chat_instance: "ignored",
      },
    });

    expect(result.callback_query?.from.id).toBe("123");
    expect(result.callback_query?.message?.chat.id).toBe("-1000000000001");
    expect(result.callback_query?.data).toBe("watch:pause:abc");
  });

  it("safely ignores unsupported update kinds", () => {
    const result = telegramUpdateSchema.parse({
      update_id: 44,
      edited_message: "deliberately not parsed",
    });

    expect(result).toEqual({ update_id: "44" });
  });

  it("accepts only safe integer Telegram ids", () => {
    expect(telegramIdSchema.parse(-9_007_199_254_740_991)).toBe(
      "-9007199254740991",
    );
    for (const id of [
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      9_007_199_254_740_992,
      "123",
    ]) {
      expect(telegramIdSchema.safeParse(id).success).toBe(false);
    }
  });

  it.each([
    ["missing update id", { message: validMessage }],
    ["non-integer update id", { update_id: 1.5, message: validMessage }],
    [
      "unsafe user id",
      {
        update_id: 1,
        message: {
          ...validMessage,
          from: { id: 9_007_199_254_740_992 },
        },
      },
    ],
    [
      "negative user id",
      {
        update_id: 1,
        message: { ...validMessage, from: { id: -1 } },
      },
    ],
    [
      "missing chat",
      { update_id: 1, message: { message_id: 1, text: "hello" } },
    ],
    [
      "malformed text",
      { update_id: 1, message: { ...validMessage, text: 123 } },
    ],
    [
      "missing callback sender",
      {
        update_id: 1,
        callback_query: { id: "callback-1", data: "action" },
      },
    ],
    [
      "empty callback id",
      {
        update_id: 1,
        callback_query: { id: "", from: { id: 1 }, data: "action" },
      },
    ],
    [
      "oversized callback data",
      {
        update_id: 1,
        callback_query: {
          id: "callback-1",
          from: { id: 1 },
          data: "é".repeat(33),
        },
      },
    ],
  ])("rejects %s", (_label, payload) => {
    expect(telegramUpdateSchema.safeParse(payload).success).toBe(false);
  });
});

describe("verifyTelegramWebhookSecret", () => {
  it("accepts an exact secret and rejects mismatches and malformed values", () => {
    expect(verifyTelegramWebhookSecret("correct-secret", "correct-secret")).toBe(
      true,
    );
    expect(verifyTelegramWebhookSecret("wrong-secret-1", "correct-secret")).toBe(
      false,
    );
    expect(verifyTelegramWebhookSecret("short", "correct-secret")).toBe(false);
    expect(verifyTelegramWebhookSecret(null, "correct-secret")).toBe(false);
    expect(verifyTelegramWebhookSecret(undefined, "correct-secret")).toBe(false);
    expect(verifyTelegramWebhookSecret("", "correct-secret")).toBe(false);
    expect(verifyTelegramWebhookSecret("", "")).toBe(false);
  });

  it("compares UTF-8 bytes safely", () => {
    expect(verifyTelegramWebhookSecret("segreto-à", "segreto-à")).toBe(true);
    expect(verifyTelegramWebhookSecret("segreto-à", "segreto-a")).toBe(false);
  });
});

describe("Telegram client", () => {
  it("sends HTML with no preview and an optional inline keyboard", async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const bodies: unknown[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), init });
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({
        ok: true,
        result: { message_id: 321, ignored: "extra response data" },
      });
    };
    const client = createTelegramClient({ token: "test-token", fetchImpl });

    await expect(
      client.sendMessage({
        chatId: "-1000000000001",
        text: "Ciao &lt;owner&gt;",
        inlineKeyboard: [
          [{ text: "Pausa", callbackData: "watch:pause:abc" }],
        ],
      }),
    ).resolves.toBe("321");

    expect(requests[0]?.url).toBe(
      "https://api.telegram.org/bottest-token/sendMessage",
    );
    expect(requests[0]?.init?.method).toBe("POST");
    expect(new Headers(requests[0]?.init?.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(bodies[0]).toEqual({
      chat_id: "-1000000000001",
      text: "Ciao &lt;owner&gt;",
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "Pausa", callback_data: "watch:pause:abc" }],
        ],
      },
    });
  });

  it("answers callback queries and validates the result", async () => {
    const bodies: unknown[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true, result: true });
    };
    const client = createTelegramClient({ token: "test-token", fetchImpl });

    await expect(
      client.answerCallbackQuery("callback-1", "Fatto"),
    ).resolves.toBeUndefined();
    expect(bodies[0]).toEqual({
      callback_query_id: "callback-1",
      text: "Fatto",
    });
  });

  it("rejects malformed successful Bot API responses", async () => {
    const sendClient = createTelegramClient({
      token: "test-token",
      fetchImpl: async () =>
        Response.json({ ok: true, result: { message_id: "321" } }),
    });
    const answerClient = createTelegramClient({
      token: "test-token",
      fetchImpl: async () => Response.json({ ok: true, result: false }),
    });

    await expect(
      sendClient.sendMessage({ chatId: "123", text: "test" }),
    ).rejects.toThrow("Telegram sendMessage returned an invalid response");
    await expect(
      answerClient.answerCallbackQuery("callback-1"),
    ).rejects.toThrow(
      "Telegram answerCallbackQuery returned an invalid response",
    );
  });

  it("sanitizes Bot API errors without exposing tokens or request payloads", async () => {
    const token = "test-secret-token";
    const text = "private request payload";
    const client = createTelegramClient({
      token,
      fetchImpl: async () =>
        Response.json({
          ok: false,
          error_code: 400,
          description: `Bad request containing ${token} and ${text}`,
        }),
    });

    let errorMessage = "";
    try {
      await client.sendMessage({ chatId: "123", text });
    } catch (error: unknown) {
      if (error instanceof Error) errorMessage = error.message;
    }

    expect(errorMessage).toBe("Telegram sendMessage failed with error code 400");
    expect(errorMessage).not.toContain(token);
    expect(errorMessage).not.toContain(text);
  });

  it("sanitizes HTTP and network failures", async () => {
    const httpClient = createTelegramClient({
      token: "test-secret-token",
      fetchImpl: async () =>
        new Response("response containing private request payload", {
          status: 403,
        }),
    });
    const networkClient = createTelegramClient({
      token: "test-secret-token",
      fetchImpl: async () => {
        throw new Error("low-level socket detail");
      },
    });

    await expect(
      httpClient.sendMessage({ chatId: "123", text: "private" }),
    ).rejects.toThrow("Telegram sendMessage failed with HTTP 403");
    await expect(
      networkClient.answerCallbackQuery("callback-1"),
    ).rejects.toThrow("Telegram answerCallbackQuery request failed");
  });
});

describe("escapeTelegramHtml", () => {
  it("escapes HTML metacharacters, including ampersands first", () => {
    expect(escapeTelegramHtml(`<b attr="x">A & B's</b>`)).toBe(
      "&lt;b attr=&quot;x&quot;&gt;A &amp; B&#39;s&lt;/b&gt;",
    );
    expect(escapeTelegramHtml("&lt;already escaped&gt;")).toBe(
      "&amp;lt;already escaped&amp;gt;",
    );
  });
});
