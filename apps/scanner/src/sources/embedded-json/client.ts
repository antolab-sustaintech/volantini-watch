import { isPathAllowedByRobots } from "../robots.js";

export const EMBEDDED_JSON_USER_AGENT =
  "VolantiniWatch/0.1 (personal retail-offer monitor)";

export interface EmbeddedJsonClientOptions {
  baseUrl: string | URL;
  fetchImpl?: typeof globalThis.fetch;
  timeoutMs?: number;
  minIntervalMs?: number;
  maxRetries?: number;
  backoffBaseMs?: number;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

export interface EmbeddedJsonValidators {
  etag?: string | null;
  lastModified?: string | null;
}

export interface EmbeddedJsonTextResult {
  notModified: boolean;
  text: string | null;
  etag: string | null;
  lastModified: string | null;
}

export class EmbeddedJsonHttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(status: number, url: URL) {
    super(`embedded-json source request failed with HTTP ${status}: ${url.toString()}`);
    this.name = "EmbeddedJsonHttpError";
    this.status = status;
    this.url = url.toString();
  }
}

function assertInteger(value: number, name: string, minimum: number): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer >= ${minimum}`);
  }
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function retryAfterMilliseconds(response: Response, now: number): number | null {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

function responseHeader(response: Response, name: string): string | null {
  const value = response.headers.get(name)?.replace(/[\r\n]/g, "").trim();
  return value ? value.slice(0, 1_024) : null;
}

/** Sequential, rate-limited public client. Stops on access-control blocks. */
export class EmbeddedJsonClient {
  readonly baseUrl: URL;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly backoffBaseMs: number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly now: () => number;
  private lastRequestAt = Number.NEGATIVE_INFINITY;
  private requestQueue: Promise<void> = Promise.resolve();
  private robotsText: string | null = null;
  private robotsLoaded = false;

  constructor(options: EmbeddedJsonClientOptions) {
    this.baseUrl = new URL(options.baseUrl);
    if (!["http:", "https:"].includes(this.baseUrl.protocol)) {
      throw new TypeError("baseUrl must use HTTP or HTTPS");
    }
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.minIntervalMs = options.minIntervalMs ?? 1_000;
    this.maxRetries = options.maxRetries ?? 1;
    this.backoffBaseMs = options.backoffBaseMs ?? 500;
    assertInteger(this.timeoutMs, "timeoutMs", 1);
    assertInteger(this.minIntervalMs, "minIntervalMs", 0);
    assertInteger(this.maxRetries, "maxRetries", 0);
    assertInteger(this.backoffBaseMs, "backoffBaseMs", 0);
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
  }

  get(path: string | URL, headers: Readonly<Record<string, string>> = {}): Promise<Response> {
    const request = this.requestQueue.then(() => this.getWithRetry(path, headers));
    this.requestQueue = request.then(
      () => undefined,
      () => undefined,
    );
    return request;
  }

  async getText(path: string | URL): Promise<string> {
    const result = await this.getConditionalText(path);
    if (result.text === null) throw new Error("embedded-json source returned 304 without validators");
    return result.text;
  }

  async getConditionalText(
    path: string | URL,
    validators: EmbeddedJsonValidators = {},
  ): Promise<EmbeddedJsonTextResult> {
    const headers: Record<string, string> = {};
    if (validators.etag) headers["If-None-Match"] = validators.etag;
    if (validators.lastModified) headers["If-Modified-Since"] = validators.lastModified;
    const response = await this.get(path, headers);
    const etag = responseHeader(response, "etag");
    const lastModified = responseHeader(response, "last-modified");
    if (response.status === 304) {
      return {
        notModified: true,
        text: null,
        etag: etag ?? validators.etag ?? null,
        lastModified: lastModified ?? validators.lastModified ?? null,
      };
    }
    if (!response.ok) {
      throw new EmbeddedJsonHttpError(
        response.status,
        new URL(response.url || path, this.baseUrl),
      );
    }
    return { notModified: false, text: await response.text(), etag, lastModified };
  }

  async isPathAllowedByRobots(path: string | URL): Promise<boolean> {
    if (!this.robotsLoaded) {
      const response = await this.get("/robots.txt");
      if (response.status === 404) {
        this.robotsText = null;
      } else if (!response.ok) {
        throw new EmbeddedJsonHttpError(
          response.status,
          new URL(response.url || "/robots.txt", this.baseUrl),
        );
      } else {
        this.robotsText = await response.text();
      }
      this.robotsLoaded = true;
    }
    if (this.robotsText === null) return true;
    const target = new URL(path, this.baseUrl);
    return isPathAllowedByRobots(
      this.robotsText,
      `${target.pathname}${target.search}`,
    );
  }

  private async getWithRetry(
    path: string | URL,
    headers: Readonly<Record<string, string>>,
  ): Promise<Response> {
    const url = new URL(path, this.baseUrl);
    for (let attempt = 0; ; attempt += 1) {
      await this.waitForRequestSlot();
      let response: Response;
      try {
        response = await this.fetchWithTimeout(url, headers);
      } catch (error) {
        if (attempt >= this.maxRetries) throw error;
        await this.sleep(Math.min(30_000, this.backoffBaseMs * 2 ** attempt));
        continue;
      }
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        throw new EmbeddedJsonHttpError(response.status, url);
      }
      if (response.status < 500 || response.status >= 600) return response;
      if (attempt >= this.maxRetries) {
        throw new EmbeddedJsonHttpError(response.status, url);
      }
      const exponentialBackoff = Math.min(30_000, this.backoffBaseMs * 2 ** attempt);
      const retryAfter = retryAfterMilliseconds(response, this.now());
      await this.sleep(Math.max(exponentialBackoff, retryAfter ?? 0));
    }
  }

  private async waitForRequestSlot(): Promise<void> {
    const wait = Math.max(
      0,
      this.minIntervalMs - (this.now() - this.lastRequestAt),
    );
    if (wait > 0) await this.sleep(wait);
    this.lastRequestAt = this.now();
  }

  private async fetchWithTimeout(
    url: URL,
    extraHeaders: Readonly<Record<string, string>>,
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        headers: {
          Accept: "text/html, application/json, application/xml;q=0.8, text/xml;q=0.8",
          "User-Agent": EMBEDDED_JSON_USER_AGENT,
          ...extraHeaders,
        },
        redirect: "follow",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}
