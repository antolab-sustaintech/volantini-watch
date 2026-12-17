import { describe, expect, it } from "vitest";
import { StructuredJsonClient } from "./client.js";
import { isPathAllowedByRobots } from "./robots.js";

describe("robots.txt evaluation", () => {
  const robots = `
# Synthetic rules
User-agent: AnotherAgent
Disallow: /

User-agent: *
Disallow: /private/
Allow: /private/public/
Disallow: /services/private
Allow: /services/private
`;

  it("uses only wildcard groups and applies longest-match Allow/Disallow", () => {
    expect(isPathAllowedByRobots(robots, "/services/public.json")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/private/offers")).toBe(false);
    expect(isPathAllowedByRobots(robots, "/private/public/offers")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/private-publicity")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/services/private")).toBe(true);
  });

  it("allows paths when no wildcard rule matches", () => {
    expect(isPathAllowedByRobots("User-agent: Other\nDisallow: /", "/x")).toBe(
      true,
    );
    expect(isPathAllowedByRobots("User-agent: *\nDisallow:", "/x")).toBe(
      true,
    );
  });

  it("honors wildcards, end anchors, query rules, and specific agent groups", () => {
    const rules = [
      "User-agent: *",
      "Disallow: /*.pdf$",
      "Disallow: /search",
      "Disallow: /catalog?label=",
      "Disallow: /catalog?period=",
      "Allow: /catalog?label=public",
    ].join("\n");
    expect(isPathAllowedByRobots(rules, "/flyer.pdf")).toBe(false);
    expect(isPathAllowedByRobots(rules, "/flyer.pdf?download=1")).toBe(true);
    expect(isPathAllowedByRobots(rules, "/search?q=x")).toBe(false);
    expect(isPathAllowedByRobots(rules, "/catalog?label=x")).toBe(false);
    expect(isPathAllowedByRobots(rules, "/catalog?label=public")).toBe(true);
    expect(isPathAllowedByRobots(rules, "/catalog?other=1")).toBe(true);

    const named = [
      "User-agent: VolantiniWatch",
      "Disallow: /private/",
      "User-agent: *",
      "Disallow: /",
    ].join("\n");
    expect(isPathAllowedByRobots(named, "/private/x")).toBe(false);
    expect(isPathAllowedByRobots(named, "/public")).toBe(true);
  });

  it("treats a missing robots.txt as allow", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("not found", { status: 404 });
    const client = new StructuredJsonClient({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });

    await expect(
      client.isPathAllowedByRobots("/services/public.json"),
    ).resolves.toBe(true);
  });
});
