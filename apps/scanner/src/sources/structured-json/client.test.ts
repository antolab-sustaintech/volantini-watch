import { describe, expect, it } from "vitest";
import {
  StructuredJsonClient,
  StructuredJsonHttpError,
  VOLANTINI_WATCH_USER_AGENT,
} from "./client.js";

describe("StructuredJsonClient", () => {
  it("uses an honest UA and retries 429 after Retry-After", async () => {
    const requests: Array<{ url: string; userAgent: string | null }> = [];
    let responseCount = 0;
    let now = 0;
    const sleeps: number[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requests.push({
        url: String(input),
        userAgent: new Headers(init?.headers).get("User-Agent"),
      });
      responseCount += 1;
      if (responseCount === 1) {
        return new Response("busy", {
          status: 429,
          headers: { "Retry-After": "2" },
        });
      }
      return Response.json({ status: "OK" });
    };
    const client = new StructuredJsonClient({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      maxRetries: 1,
      backoffBaseMs: 100,
      now: () => now,
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        now += milliseconds;
      },
    });

    await expect(client.getJson("/public.json")).resolves.toEqual({
      status: "OK",
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toBe("https://source.invalid/public.json");
    expect(requests[0]?.userAgent).toBe(VOLANTINI_WATCH_USER_AGENT);
    expect(sleeps).toContain(2_000);
  });

  it("fails immediately on access-control responses", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response("forbidden", { status: 403 });
    };
    const client = new StructuredJsonClient({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      maxRetries: 3,
      sleep: async () => {
        throw new Error("A forbidden response must not be retried");
      },
    });

    await expect(client.get("/private.json")).rejects.toMatchObject({
      name: "StructuredJsonHttpError",
      status: 403,
    } satisfies Partial<StructuredJsonHttpError>);
    expect(calls).toBe(1);
  });

  it("uses conditional headers and treats 304 as an unchanged observation", async () => {
    let sentIfNoneMatch: string | null = null;
    let sentIfModifiedSince: string | null = null;
    const client = new StructuredJsonClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      fetchImpl: async (_input, init) => {
        const headers = new Headers(init?.headers);
        sentIfNoneMatch = headers.get("If-None-Match");
        sentIfModifiedSince = headers.get("If-Modified-Since");
        return new Response(null, {
          status: 304,
          headers: { ETag: '"stored-etag"', "Last-Modified": "Mon, 14 Dec 2026 05:30:00 GMT" },
        });
      },
    });

    const result = await client.getConditionalText("/page.json", {
      etag: '"stored-etag"',
      lastModified: "Sun, 13 Dec 2026 05:30:00 GMT",
    });

    expect(sentIfNoneMatch).toBe('"stored-etag"');
    expect(sentIfModifiedSince).toBe("Sun, 13 Dec 2026 05:30:00 GMT");
    expect(result).toEqual({
      notModified: true,
      text: null,
      etag: '"stored-etag"',
      lastModified: "Mon, 14 Dec 2026 05:30:00 GMT",
    });
  });

  it("enforces the minimum interval between sequential requests", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const fetchImpl: typeof fetch = async () => Response.json({ ok: true });
    const client = new StructuredJsonClient({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 1_000,
      now: () => now,
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        now += milliseconds;
      },
    });

    await client.getJson("/first.json");
    await client.getJson("/second.json");

    expect(sleeps).toEqual([1_000]);
  });
});
