import { describe, expect, it } from "vitest";
import {
  NuxtPayloadClient,
  NuxtPayloadHttpError,
  NUXT_PAYLOAD_USER_AGENT,
} from "./client.js";

describe("NuxtPayloadClient", () => {
  it("uses an honest UA and stops immediately on 403 and 429", async () => {
    for (const status of [403, 429]) {
      let calls = 0;
      let userAgent: string | null = null;
      const client = new NuxtPayloadClient({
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
      await expect(client.getText("/offerte")).rejects.toMatchObject({
        name: "NuxtPayloadHttpError",
        status,
      } satisfies Partial<NuxtPayloadHttpError>);
      expect(calls).toBe(1);
      expect(userAgent).toBe(NUXT_PAYLOAD_USER_AGENT);
    }
  });

  it("retries a transient 5xx response with backoff", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const client = new NuxtPayloadClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      maxRetries: 1,
      backoffBaseMs: 100,
      fetchImpl: async () => {
        calls += 1;
        return calls === 1
          ? new Response("busy", { status: 503 })
          : new Response("<html>ok</html>", { status: 200 });
      },
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    });
    await expect(client.getText("/offerte")).resolves.toBe("<html>ok</html>");
    expect(calls).toBe(2);
    expect(sleeps).toContain(100);
  });

  it("enforces the minimum interval and robots queries", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const requested: string[] = [];
    const client = new NuxtPayloadClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 1_000,
      now: () => now,
      fetchImpl: async (input) => {
        requested.push(String(input));
        if (String(input).endsWith("/robots.txt")) {
          return new Response("User-agent: *\nDisallow: /search", { status: 200 });
        }
        return new Response("ok", { status: 200 });
      },
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        now += milliseconds;
      },
    });
    await expect(client.isPathAllowedByRobots("/offerte")).resolves.toBe(true);
    await expect(client.isPathAllowedByRobots("/search?q=x")).resolves.toBe(false);
    await client.getText("/offerte");
    await client.getText("/punti-vendita");
    expect(requested).toContain("https://source.invalid/robots.txt");
    expect(sleeps).toEqual([1_000, 1_000]);
  });

  it("treats a missing robots.txt as allow", async () => {
    const client = new NuxtPayloadClient({
      baseUrl: "https://source.invalid",
      minIntervalMs: 0,
      fetchImpl: async () => new Response("not found", { status: 404 }),
    });
    await expect(client.isPathAllowedByRobots("/offerte")).resolves.toBe(true);
  });
});
