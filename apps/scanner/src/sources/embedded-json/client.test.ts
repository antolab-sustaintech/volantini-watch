import { describe, expect, it } from "vitest";
import {
  EmbeddedJsonClient,
  EmbeddedJsonHttpError,
  EMBEDDED_JSON_USER_AGENT,
} from "./client.js";

describe("EmbeddedJsonClient", () => {
  it("uses an honest UA and stops immediately on 403 and 429", async () => {
    for (const status of [403, 429]) {
      let calls = 0;
      let userAgent: string | null = null;
      const client = new EmbeddedJsonClient({
        baseUrl: "https://source.invalid",
        minIntervalMs: 0,
        maxRetries: 3,
        fetchImpl: async (_input, init) => {
          calls += 1;
          userAgent = new Headers(init?.headers).get("User-Agent");
          return new Response("blocked", { status });
        },
        sleep: async () => {
          throw new Error("blocked responses must not be retried");
        },
      });
      await expect(client.getText("/")).rejects.toMatchObject({
        name: "EmbeddedJsonHttpError",
        status,
      } satisfies Partial<EmbeddedJsonHttpError>);
      expect(calls).toBe(1);
      expect(userAgent).toBe(EMBEDDED_JSON_USER_AGENT);
    }
  });

  it("uses conditional headers and treats 304 as unchanged", async () => {
    let ifNoneMatch: string | null = null;
    let ifModifiedSince: string | null = null;
    const client = new EmbeddedJsonClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      fetchImpl: async (_input, init) => {
        const headers = new Headers(init?.headers);
        ifNoneMatch = headers.get("If-None-Match");
        ifModifiedSince = headers.get("If-Modified-Since");
        return new Response(null, {
          status: 304,
          headers: { ETag: '"stored"', "Last-Modified": "Mon, 14 Dec 2026 05:30:00 GMT" },
        });
      },
    });
    await expect(client.getConditionalText("/page", {
      etag: '"stored"',
      lastModified: "Sun, 13 Dec 2026 05:30:00 GMT",
    })).resolves.toEqual({
      notModified: true,
      text: null,
      etag: '"stored"',
      lastModified: "Mon, 14 Dec 2026 05:30:00 GMT",
    });
    expect(ifNoneMatch).toBe('"stored"');
    expect(ifModifiedSince).toBe("Sun, 13 Dec 2026 05:30:00 GMT");
  });

  it("retries transient 5xx responses with backoff", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const client = new EmbeddedJsonClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      maxRetries: 1,
      backoffBaseMs: 100,
      fetchImpl: async () => {
        calls += 1;
        return calls === 1
          ? new Response("busy", { status: 503 })
          : new Response("ok", { status: 200 });
      },
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    });
    await expect(client.getText("/")).resolves.toBe("ok");
    expect(calls).toBe(2);
    expect(sleeps).toContain(100);
  });

  it("checks robots and enforces minimum request spacing", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const requests: string[] = [];
    const client = new EmbeddedJsonClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 1_000,
      now: () => now,
      fetchImpl: async (input) => {
        const url = String(input);
        requests.push(url);
        if (url.endsWith("/robots.txt")) {
          return new Response("User-agent: *\nDisallow: /private", { status: 200 });
        }
        return new Response("ok", { status: 200 });
      },
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        now += milliseconds;
      },
    });
    await expect(client.isPathAllowedByRobots("/")).resolves.toBe(true);
    await expect(client.isPathAllowedByRobots("/private/x")).resolves.toBe(false);
    await client.getText("/");
    await client.getText("/second");
    expect(requests).toContain("https://source.invalid/robots.txt");
    expect(sleeps).toEqual([1_000, 1_000]);
  });

  it("treats a missing robots.txt as allow", async () => {
    const client = new EmbeddedJsonClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      fetchImpl: async () => new Response("not found", { status: 404 }),
    });
    await expect(client.isPathAllowedByRobots("/")).resolves.toBe(true);
  });
});
