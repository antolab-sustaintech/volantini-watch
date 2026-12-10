import { describe, expect, it, vi } from "vitest";
import { configureTelegramWebhook } from "./telegram-webhook.js";

const env = {
  TELEGRAM_BOT_TOKEN: "synthetic-token",
  TELEGRAM_WEBHOOK_SECRET: "synthetic-secret",
  PUBLIC_APP_URL: "https://app.example.invalid",
};

describe("Telegram webhook configuration", () => {
  it("sets only the supported update kinds and secret header", async () => {
    const fetchImpl = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(
      JSON.stringify({ ok: true, result: true }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));
    await configureTelegramWebhook(env, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toContain("api.telegram.org");
    expect(JSON.parse(String(init?.body))).toEqual({
      url: "https://app.example.invalid/api/telegram/webhook",
      secret_token: "synthetic-secret",
      allowed_updates: ["message", "callback_query"],
    });
  });

  it("rejects non-HTTPS app URLs and sanitized API failures", async () => {
    await expect(configureTelegramWebhook({ ...env, PUBLIC_APP_URL: "http://localhost:3000" })).rejects.toThrow("HTTPS");
    const fetchImpl = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("no", { status: 500 }));
    await expect(configureTelegramWebhook(env, fetchImpl)).rejects.toThrow("HTTP 500");
    expect(fetchImpl.mock.calls[0]?.[1]?.body).not.toEqual(expect.stringContaining("synthetic-token"));
  });
});
