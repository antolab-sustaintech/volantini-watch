import { isPathAllowedByRobots } from "./robots.js";

export const VOLANTINI_WATCH_USER_AGENT =
  "VolantiniWatch/0.1 (personal retail-offer monitor)";

export interface DigitalGridUrlParams {
  abbrev: string;
  page: number;
  rows: number;
  codPromo: string;
}

export interface ConditionalValidators {
  etag?: string | null;
  lastModified?: string | null;
}

export interface ConditionalTextResult {
  notModified: boolean;
  text: string | null;
  etag: string | null;
  lastModified: string | null;
}

export interface StructuredJsonClientOptions {
  baseUrl: string | URL;
  fetchImpl?: typeof globalThis.fetch;
  timeoutMs?: number;
  minIntervalMs?: number;
  maxRetries?: number;
  backoffBaseMs?: number;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

export class StructuredJsonHttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(status: number, url: URL) {
    super(`structured-json request failed with HTTP ${status}: ${url.toString()}`);
    this.name = "StructuredJsonHttpError";
    this.status = status;
    this.url = url.toString();
  }
}

function assertInteger(value: number, name: string, minimum: number): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer >= ${minimum}`);
  }
}

function requiredPathValue(value: string, name: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new TypeError(`${name} must not be empty`);
  return encodeURIComponent(trimmed);
}

export function buildDigitalGridUrl(
  baseUrl: string | URL,
  params: DigitalGridUrlParams,
): URL {
  assertInteger(params.page, "page", 0);
  assertInteger(params.rows, "rows", 1);
  const abbrev = requiredPathValue(params.abbrev, "abbrev");
  const codPromo = requiredPathValue(params.codPromo, "codPromo");
  return new URL(
    `/services/istituzionale35/digital-grid.condition:nav_menu.abbrev:${abbrev}.page:${params.page}.rows:${params.rows}.codPromo:${codPromo}.json`,
    baseUrl,
  );
}

export function buildStorePublicationsUrl(
  baseUrl: string | URL,
  abbrev: string,
): URL {
  const encoded = requiredPathValue(abbrev, "abbrev").toLowerCase();
  return new URL(`/it-it/promozioni/volantini.${encoded}.html`, baseUrl);
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function retryAfterMilliseconds(
  response: Response,
  now: number,
): number | null {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

/** A sequential, rate-limited public HTTP client. It never bypasses blocks. */
function responseHeader(response: Response, name: string): string | null {
  const value = response.headers.get(name)?.replace(/[\r\n]/g, "").trim();
  return value ? value.slice(0, 1_024) : null;
}

export class StructuredJsonClient {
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

  constructor(options: StructuredJsonClientOptions) {
    this.baseUrl = new URL(options.baseUrl);
    if (!["http:", "https:"].includes(this.baseUrl.protocol)) {
      throw new TypeError("baseUrl must use HTTP or HTTPS");
    }
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.minIntervalMs = options.minIntervalMs ?? 1_000;
    this.maxRetries = options.maxRetries ?? 3;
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

  async getJson(path: string | URL): Promise<unknown> {
    const response = await this.get(path);
    if (!response.ok) throw new StructuredJsonHttpError(response.status, new URL(response.url || path, this.baseUrl));
    return (await response.json()) as unknown;
  }

  async getText(path: string | URL): Promise<string> {
    const response = await this.get(path);
    if (!response.ok) throw new StructuredJsonHttpError(response.status, new URL(response.url || path, this.baseUrl));
    return response.text();
  }

  /**
   * Fetch text with optional HTTP validators. A 304 has no body and is returned
   * as a successful unchanged observation, not as an error.
   */
  async getConditionalText(
    path: string | URL,
    validators: ConditionalValidators = {},
  ): Promise<ConditionalTextResult> {
    const headers: Record<string, string> = {};
    if (validators.etag) headers["If-None-Match"] = validators.etag;
    if (validators.lastModified) headers["If-Modified-Since"] = validators.lastModified;
    const response = await this.get(path, headers);
    const etag = responseHeader(response, "etag");
    const lastModified = responseHeader(response, "last-modified");
    if (response.status === 304) {
      return { notModified: true, text: null, etag: etag ?? validators.etag ?? null, lastModified: lastModified ?? validators.lastModified ?? null };
    }
    if (!response.ok) throw new StructuredJsonHttpError(response.status, new URL(response.url || path, this.baseUrl));
    return { notModified: false, text: await response.text(), etag, lastModified };
  }

  async isPathAllowedByRobots(path: string | URL): Promise<boolean> {
    if (!this.robotsLoaded) {
      const response = await this.get("/robots.txt");
      if (response.status === 404) {
        this.robotsText = null;
      } else if (!response.ok) {
        throw new StructuredJsonHttpError(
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
      const response = await this.fetchWithTimeout(url, headers);

      if (response.status === 401 || response.status === 403) {
        throw new StructuredJsonHttpError(response.status, url);
      }
      if (response.status !== 429 && response.status < 500) return response;
      if (response.status >= 600) return response;
      if (attempt >= this.maxRetries) {
        throw new StructuredJsonHttpError(response.status, url);
      }

      const exponentialBackoff = Math.min(
        30_000,
        this.backoffBaseMs * 2 ** attempt,
      );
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
          Accept: "application/json, text/html;q=0.9, text/plain;q=0.8",
          "User-Agent": VOLANTINI_WATCH_USER_AGENT,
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
